/**
 * One live read of "Funding across venues", through the app's own `createVenuesSource`, printed
 * as a table: a check by eye against docs/coingecko-venues-research.md §2.4's worked example. Read-only.
 *
 *   COINGECKO_API_KEY=... node apps/web/scripts/venues-live.ts [SYMBOL ...]   (default SOL)
 *
 * Requests: one CoinGecko `/derivatives` and one `/simple/price` (the key goes only in their
 * header), Binance fundingInfo 1, Bybit instruments-info 4, OKX funding-rate 4 to 8, and one
 * Phoenix `/v1/funding/{symbol}/rates` per market for the last 48 hours (the app reads it through
 * `lib/server/funding.ts`'s cache instead). Never prints the key.
 */

import { fetchRates, pct, signedPct, summarize, type MarketFunding } from "@funding/feed-client";
import { VENUE_MARKETS, coingeckoApi } from "../lib/venues/model.ts";
import { createVenuesSource } from "../lib/venues/source.ts";

const nowS = () => Math.floor(Date.now() / 1000);

async function phoenix(symbol: string): Promise<MarketFunding> {
  const t = nowS();
  try {
    const prints = await fetchRates({
      symbol,
      startMs: (t - 48 * 3600) * 1000,
      endMs: t * 1000,
      limit: 72,
    });
    return summarize(symbol, prints, t);
  } catch (e) {
    return { symbol, ok: false, error: (e as Error).message, fetchedAt: t };
  }
}

const source = createVenuesSource({
  fetch: (input, init) => fetch(input, init),
  now: nowS,
  apiKey: () => process.env.COINGECKO_API_KEY,
  api: coingeckoApi(process.env),
  phoenix,
});

const utc = (s: number) => new Date(s * 1000).toISOString().slice(11, 19);
const snap = await source.snapshot();
if (!snap.coingecko.ok) throw new Error(`CoinGecko: ${snap.coingecko.error}`);

const symbols = process.argv.length > 2 ? process.argv.slice(2) : ["SOL"];
const cgAt = snap.coingecko.snapshotAt;
console.log(
  `${snap.attribution}. CoinGecko snapshot ${cgAt === null ? "?" : `${utc(cgAt)} UTC (age ${snap.generatedAt - cgAt} s)`}` +
    `, read ${utc(snap.generatedAt)} UTC${snap.coingecko.staleReason ? `, STALE: ${snap.coingecko.staleReason}` : ""}`,
);

for (const symbol of symbols) {
  const m = snap.markets.find((x) => x.symbol === symbol);
  if (!m) throw new Error(`${symbol}: not in ${VENUE_MARKETS.map((x) => x.symbol).join(", ")}`);
  console.log(
    `\n${symbol}: CoinGecko spot ${m.spot ? `$${m.spot.usd} (24 h ${m.spot.change24hPct} %)` : "n/a"}`,
  );
  const head = [
    "Venue",
    "Ticker",
    "Native (CG)",
    "Interval",
    "Kind",
    "%/h",
    "Annual",
    "Gap Phoenix−venue %/h",
    "Gap annual",
    "OI CG USD",
    "Basis %",
    "As of",
  ];
  const rows: string[][] = [];
  const p = m.phoenix;
  rows.push(
    p.ok
      ? [
          "Phoenix, external",
          symbol,
          `applied ${utc(p.boundary)}`,
          "1 h",
          "applied",
          pct(BigInt(p.perHourWad), 6),
          `${pct(BigInt(p.annualWad), 2)} %`,
          "",
          "",
          "",
          "",
          utc(p.boundary),
        ]
      : ["Phoenix, external", symbol, `error: ${p.error}`, "", "", "", "", "", "", "", "", ""],
  );
  for (const v of m.venues) {
    if (v.status !== "quoted") {
      const why =
        v.status === "not_quoted"
          ? "not quoted in the last 24 h"
          : v.status === "invalid"
            ? `invalid: ${v.error}`
            : "no data";
      rows.push([v.name, v.ticker, why, "", "", "", "", "", "", "", "", ""]);
      continue;
    }
    const gap = v.gapPerHourWad === null ? null : BigInt(v.gapPerHourWad);
    rows.push([
      v.name,
      v.ticker,
      v.nativePct,
      `${v.interval.minutes / 60} h${
        v.interval.origin === "table"
          ? " (table)"
          : v.interval.origin === "assumed"
            ? " (unverified)"
            : ""
      }`,
      v.rateKind === "settled" ? "settled" : "in progress",
      pct(BigInt(v.perHourWad), 6),
      `${pct(BigInt(v.annualWad), 2)} %`,
      gap === null ? "" : signedPct(gap, 6),
      gap === null || v.gapAnnualWad === null ? "" : `${signedPct(BigInt(v.gapAnnualWad), 2)} %`,
      v.oiUsd === null
        ? ""
        : `${Math.round(Number(v.oiUsd)).toLocaleString("en-US")}${v.oiSides === "one" ? " (1 side)" : v.oiSides === "half_native" ? " (half of HL's own)" : ""}`,
      v.basisPct ?? "",
      utc(v.asOf),
    ]);
  }
  const width = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const line = (r: string[]) => `| ${r.map((c, i) => c.padEnd(width[i]!)).join(" | ")} |`;
  console.log(line(head));
  console.log(`|${width.map((w) => "-".repeat(w + 2)).join("|")}|`);
  for (const r of rows) console.log(line(r));
  for (const v of m.venues) {
    if (v.status === "quoted") console.log(`  ${v.name}: interval ${v.interval.note}`);
  }
}
