import { readFileSync } from "node:fs";
import { parseRates, printToJson, type MarketHistory } from "@funding/feed-client";
import { describe, expect, it } from "vitest";
import { parseFundingHistory } from "@/lib/spread/hyperliquid";
import {
  CROSS_CHECK_TOLERANCE_WAD,
  buildPrints,
  buildSpreadMarket,
  buildSpreadsSnapshot,
  parseHours,
  type SpreadAsset,
} from "@/lib/spread/model";
import type { HlHistory } from "@/lib/spread/source";
import type { VenuesSnapshot } from "@/lib/venues/model";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/spread/${name}`, import.meta.url), "utf8"));

// Both venues read on 2026-12-13 for SOL, the six hours to 08:00 UTC.
const H = 1797148800;
const NOW = H + 3000; // 08:50 UTC
const phoenixPrints = parseRates("SOL", fixture("phoenix-sol-rates.json")).map(printToJson);
const hlPrints = parseFundingHistory("SOL", fixture("hl-sol-funding-history.json"));

const phoenix = (prints = phoenixPrints): MarketHistory => ({
  source: "phoenix-external",
  symbol: "SOL",
  ok: true,
  prints,
  fetchedAt: NOW - 30,
});
const hl = (prints = hlPrints): HlHistory => ({
  ok: true,
  coin: "SOL",
  prints,
  fetchedAt: NOW - 20,
});

function venues(hlPerHourWad: string, asOf: number): VenuesSnapshot {
  return {
    attribution: "Data by CoinGecko API",
    generatedAt: NOW,
    coingecko: { ok: true, snapshotAt: asOf, fetchedAt: NOW - 60 },
    markets: [
      {
        symbol: "SOL",
        coinId: "solana",
        spot: { usd: "131.2", change24hPct: "-1.2", at: asOf },
        phoenix: { ok: false, source: "phoenix-external", error: "unused" },
        phoenixMarket: { ticker: "SOL", oiUsd: "4100000", basisPct: "0.01", asOf },
        venues: [
          {
            venue: "hyperliquid",
            name: "Hyperliquid",
            ticker: "SOL-USD",
            status: "quoted",
            rateKind: "settled",
            nativePct: "0.00074083",
            interval: { minutes: 60, origin: "hourly", verified: true, note: "1 h" },
            perHourWad: hlPerHourWad,
            annualWad: "0",
            gapPerHourWad: null,
            gapAnnualWad: null,
            oiUsd: "250000000",
            oiSides: "half_native",
            basisPct: "-0.02",
            price: "131.1",
            asOf,
          },
        ],
      },
    ],
  };
}

describe("/api/spreads body", () => {
  it("pairs the 08:00 prints: d = 0.001203 % − 0.00074083 % per hour, short Phoenix", () => {
    const m = buildSpreadMarket("SOL", phoenix(), hl(), null, NOW);
    expect(m.marketId).toBe("spread:SOL:phoenix-hyperliquid:s1");
    expect(m.label).toBe("Phoenix minus Hyperliquid");
    expect(m.legA).toMatchObject({
      ok: true,
      venue: "phoenix",
      source: "phoenix-external",
      unit: "wad_fraction_per_hour",
      intervalSeconds: 3600,
      status: "settled",
      boundary: H,
      rateWadPerHour: "12030000000000",
      pctPerHour: "0.001203",
      freshness: "current",
      stale: false,
    });
    expect(m.legB).toMatchObject({
      ok: true,
      venue: "hyperliquid",
      boundary: H,
      observedAt: H,
      rateWadPerHour: "7408300000000",
      pctPerHour: "0.00074083",
      stale: false,
    });
    expect(m.pairing).toEqual({ expectedBoundary: H, newestBoundary: H, status: "paired" });
    expect(m.spread).toMatchObject({
      boundary: H,
      rateWadPerHour: "4621700000000",
      pctPerHour: "0.00046217",
      simpleAnnualWad: (4_621_700_000_000n * 8760n).toString(),
      direction: { phoenix: "short", hyperliquid: "long", swap: "short_floating" },
      stale: false,
    });
  });

  it("when Phoenix has the next hour and Hyperliquid not yet: pending, the spread stays on the last pair", () => {
    const next = { ...phoenixPrints.at(-1)!, ts: H + 3601, boundary: H + 3600 };
    const m = buildSpreadMarket(
      "SOL",
      phoenix([...phoenixPrints, next]),
      hl(),
      null,
      H + 3600 + 60,
    );
    expect(m.pairing).toMatchObject({
      newestBoundary: H + 3600,
      status: "pending",
      reason: "hyperliquid_missing",
    });
    expect(m.spread).toMatchObject({ boundary: H, freshness: "awaiting", stale: false });
    expect(m.legB).toMatchObject({ boundary: H, freshness: "awaiting" });
  });

  it("past the grace window the last pair is stale, not presented as current", () => {
    const m = buildSpreadMarket("SOL", phoenix(), hl(), null, H + 3600 + 400);
    expect(m.spread).toMatchObject({ boundary: H, freshness: "stale", stale: true });
    expect(m.legA.stale).toBe(true);
  });

  it("a failed leg is an error, never a zero rate, and there is no spread", () => {
    const m = buildSpreadMarket(
      "SOL",
      phoenix(),
      { ok: false, coin: "SOL", error: "api.hyperliquid.xyz/info: HTTP 502", fetchedAt: NOW },
      null,
      NOW,
    );
    expect(m.legB).toMatchObject({
      ok: false,
      stale: true,
      error: "api.hyperliquid.xyz/info: HTTP 502",
    });
    expect(m.pairing).toMatchObject({ status: "pending", reason: "hyperliquid_missing" });
    expect(m.spread).toBeNull();
  });

  it("CoinGecko's Hyperliquid figure matches the official print of its snapshot hour", () => {
    const m = buildSpreadMarket("SOL", phoenix(), hl(), venues("7408300000000", H + 600), NOW);
    expect(m.coingecko.crossCheck).toMatchObject({
      status: "match",
      boundary: H,
      differenceWad: "0",
      toleranceWad: CROSS_CHECK_TOLERANCE_WAD.toString(),
    });
    expect(m.coingecko.hyperliquid).toMatchObject({
      ticker: "SOL-USD",
      oiUsd: "250000000",
      oiSides: "half_native",
    });
    expect(m.coingecko.phoenix).toMatchObject({ basisPct: "0.01" });
    expect(m.coingecko.spot?.usd).toBe("131.2");
  });

  it("in an hour's first minutes CoinGecko may still show the previous print: a match, not a divergence", () => {
    // 07:00's print is 0.0000047018; a snapshot at 08:01 still showing it.
    const m = buildSpreadMarket("SOL", phoenix(), hl(), venues("4701800000000", H + 60), NOW);
    expect(m.coingecko.crossCheck).toMatchObject({ status: "match", boundary: H - 3600 });
  });

  it("a real difference is reported with both values", () => {
    const m = buildSpreadMarket("SOL", phoenix(), hl(), venues("9000000000000", H + 600), NOW);
    expect(m.coingecko.crossCheck).toMatchObject({
      status: "diverges",
      coingeckoWadPerHour: "9000000000000",
      officialWadPerHour: "7408300000000",
      differenceWad: "1591700000000",
    });
    // The cross-check never changes the leg.
    expect(m.legB).toMatchObject({ rateWadPerHour: "7408300000000" });
  });

  it("no CoinGecko read: context empty, cross-check unavailable, the legs unaffected", () => {
    const s = buildSpreadsSnapshot([{ asset: "SOL", phoenix: phoenix(), hl: hl() }], null, NOW);
    expect(s.coingecko).toMatchObject({
      ok: false,
      stale: true,
      attribution: "Data by CoinGecko API",
    });
    expect(s.markets[0]!.coingecko.crossCheck.status).toBe("unavailable");
    expect(s.markets[0]!.spread?.rateWadPerHour).toBe("4621700000000");
    expect(s.settlement.status).toBe("not_live");
    expect(s.disabled.map((d) => d.asset)).toEqual(["HYPE"]);
  });

  it("CoinGecko's snapshot older than 12 minutes is marked stale", () => {
    const s = buildSpreadsSnapshot([], venues("1", NOW - 721), NOW);
    expect(s.coingecko).toMatchObject({ ok: true, stale: true });
    expect(buildSpreadsSnapshot([], venues("1", NOW - 600), NOW).coingecko.stale).toBe(false);
  });

  it("financial values are strings in the JSON body", () => {
    const s = buildSpreadsSnapshot([{ asset: "SOL", phoenix: phoenix(), hl: hl() }], null, NOW);
    const json = JSON.parse(JSON.stringify(s)) as {
      markets: { spread: Record<string, unknown> }[];
    };
    for (const k of ["rateWadPerHour", "pctPerHour", "simpleAnnualWad"]) {
      expect(typeof json.markets[0]!.spread[k]).toBe("string");
    }
  });
});

describe("/api/spreads/{asset}/prints body", () => {
  it("one row per hour to the current one; the six fixture hours pair, older ones are pending", () => {
    const b = buildPrints("SOL" as SpreadAsset, phoenix(), hl(), 8, NOW);
    expect(b.from).toBe(H - 7 * 3600);
    expect(b.to).toBe(H);
    expect(b.prints).toHaveLength(8);
    expect(b.counts).toEqual({ paired: 6, pending: 2 });
    expect(b.prints[0]).toMatchObject({
      status: "pending",
      reason: "both_missing",
      spreadWadPerHour: null,
    });
    // 03:00: Phoenix 0.001215 %, Hyperliquid 0.00125 %: d = −0.000035 %, a sign flip from 08:00.
    expect(b.prints[2]).toMatchObject({
      boundary: H - 5 * 3600,
      status: "paired",
      spreadWadPerHour: "-350000000000",
      phoenix: { pctPerHour: "0.001215" },
      hyperliquid: { pctPerHour: "0.00125" },
    });
    expect(b.prints.at(-1)).toMatchObject({ boundary: H, spreadWadPerHour: "4621700000000" });
    expect(b.sources.hyperliquid).toMatchObject({
      ok: true,
      stale: false,
      source: "hyperliquid-funding-history",
    });
  });

  it("the current hour without a Hyperliquid print is pending, with Phoenix's leg shown", () => {
    const next = { ...phoenixPrints.at(-1)!, ts: H + 3601, boundary: H + 3600 };
    const b = buildPrints("SOL", phoenix([...phoenixPrints, next]), hl(), 2, H + 3600 + 30);
    expect(b.prints.at(-1)).toMatchObject({
      status: "pending",
      reason: "hyperliquid_missing",
      hyperliquid: null,
      phoenix: { pctPerHour: "0.001203" },
      spreadWadPerHour: null,
    });
  });

  it("hours: 1 to 720, default 168", () => {
    expect(parseHours(null)).toBe(168);
    expect(parseHours("24")).toBe(24);
    expect(parseHours("0")).toBe(1);
    expect(parseHours("9999")).toBe(720);
    for (const bad of ["-1", "1.5", "abc", "1e3", ""]) expect(parseHours(bad)).toBe(168);
  });
});

describe("the cross-check on real answers", () => {
  // CoinGecko's /derivatives of 2026-12-11 19:45 UTC (the venues fixture) and Hyperliquid's
  // fundingHistory for the same two hours, read afterwards. CoinGecko's ETH row (snapshot 19:40)
  // is Hyperliquid's 19:00 print; the 18:00 print differs, so the hour rule matters.
  it("matches CoinGecko's Hyperliquid ETH and SOL figures to the official prints exactly", async () => {
    const { buildMarket, NO_INTERVALS, VENUE_MARKETS, parseDerivatives } =
      await import("@/lib/venues/model");
    const cg = fixture("../venues/cg-derivatives.json") as { body: unknown };
    const rows = parseDerivatives(cg.body);
    const now = 1797018305;
    for (const asset of ["ETH", "SOL"] as const) {
      const vm = VENUE_MARKETS.find((m) => m.symbol === asset)!;
      const table = buildMarket(
        vm,
        { rows, prices: null },
        NO_INTERVALS,
        {
          symbol: asset,
          ok: false,
          error: "unused",
          fetchedAt: now,
        },
        now,
      );
      const venuesSnap: VenuesSnapshot = {
        attribution: "Data by CoinGecko API",
        generatedAt: now,
        coingecko: { ok: true, snapshotAt: 1797018047, fetchedAt: now },
        markets: [table],
      };
      const prints = parseFundingHistory(
        asset,
        fixture(`hl-${asset.toLowerCase()}-2026-12-11.json`),
      );
      const m = buildSpreadMarket(
        asset,
        { source: "phoenix-external", symbol: asset, ok: false, error: "unused", fetchedAt: now },
        { ok: true, coin: asset, prints, fetchedAt: now },
        venuesSnap,
        now,
      );
      expect(m.coingecko.crossCheck).toMatchObject({
        status: "match",
        boundary: 1797015600,
        differenceWad: "0",
      });
    }
  });
});
