import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildPairsBody, type CgLeg } from "@/lib/spread/cg";
import { pairOf, parsePairKey, phoenixGap, screen } from "@/lib/spread/pairs";
import { parsePairs } from "@/lib/spread/pairsSchema";
import {
  VENUE_MARKETS,
  parseBinanceFundingInfo,
  parseBybitInstrument,
  parseDerivatives,
  parseOkxFundingRate,
  parseSimplePrice,
  type IntervalTable,
} from "@/lib/venues/model";

// CoinGecko's /derivatives and /simple/price of 2026-12-11 19:45 UTC and the venues' intervals
// (the venues fixtures), through the Spread and Arbitrage pages' pure half.

const dir = new URL("./fixtures/venues/", import.meta.url);
const fixture = (name: string): unknown =>
  (JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { body: unknown }).body;
const NOW = 1797018400;
const SNAPSHOT = 1797018049;
const rows = parseDerivatives(fixture("cg-derivatives.json"));
const prices = parseSimplePrice(fixture("cg-simple-price.json"));
const intervals: IntervalTable = {
  binance: {
    readAt: NOW - 60,
    bySymbol: parseBinanceFundingInfo(fixture("binance-fundingInfo.json")),
  },
  bybit: new Map(
    VENUE_MARKETS.map((m) => {
      const s = m.tickers.bybit;
      return [
        s,
        {
          minutes: parseBybitInstrument(fixture(`bybit-instruments-${s}.json`), s),
          readAt: NOW - 60,
        },
      ];
    }),
  ),
  okx: new Map(
    VENUE_MARKETS.map((m) => {
      const s = m.tickers.okx;
      return [
        s,
        {
          minutes: parseOkxFundingRate(fixture(`okx-funding-rate-${s}.json`), s),
          readAt: NOW - 60,
        },
      ];
    }),
  ),
};
const body = buildPairsBody(
  { rows, prices, fetchedAt: NOW - 100, snapshotAt: SNAPSHOT, intervals },
  NOW,
);
const sol = body.assets.find((a) => a.symbol === "SOL")!;
const leg = (v: string) => sol.legs.find((l) => l.venue === v)!;

describe("CoinGecko legs", () => {
  it("every rate is CoinGecko's, Phoenix's row included as the hour in progress", () => {
    expect(parsePairs(JSON.parse(JSON.stringify(body)))).toEqual(body);
    expect(body.source).toBe("coingecko-derivatives");
    expect(body.coingecko).toMatchObject({ ok: true, snapshotAt: SNAPSHOT, stale: false });
    expect(leg("phoenix")).toMatchObject({
      rateKind: "in_progress",
      nativePct: "0.0012435601350151",
      interval: { minutes: 60, verified: true },
      oiUsd: "4528522.06",
      volumeUsd: "9389884.2",
    });
    expect(leg("hyperliquid")).toMatchObject({ rateKind: "settled", perHourWad: "12500000000000" });
  });

  it("normalises an 8-hour venue to per hour: Binance SOL 0.01 % / 8 h = 0.00125 %/h", () => {
    expect(leg("binance")).toMatchObject({
      nativePct: "0.01",
      interval: { minutes: 480 },
      perHourWad: "12500000000000",
      volumeUsd: "1244618067.5",
    });
  });

  it("without a CoinGecko read: no legs, marked stale", () => {
    const b = buildPairsBody(
      { rows: null, prices: null, fetchedAt: null, snapshotAt: null, intervals },
      NOW,
    );
    expect(b.coingecko).toMatchObject({ ok: false, stale: true });
    expect(b.assets.every((a) => a.legs.length === 0)).toBe(true);
  });
});

describe("pairs", () => {
  it("A − B in the order given, never flipped; direction shorts the higher rate", () => {
    const p = pairOf(leg("phoenix"), leg("hyperliquid"));
    expect(p.spread).toBe(BigInt(leg("phoenix").perHourWad) - 12_500_000_000_000n);
    expect(p.spread < 0n).toBe(true);
    expect(p.short?.venue).toBe("hyperliquid");
    expect(p.long?.venue).toBe("phoenix");
    const q = pairOf(leg("hyperliquid"), leg("phoenix"));
    expect(q.spread).toBe(-p.spread);
    expect(q.short?.venue).toBe("hyperliquid");
  });

  it("flags an hour in progress against a settled print, and different intervals", () => {
    const p = pairOf(leg("phoenix"), leg("hyperliquid"));
    expect(p.mixedKinds).toBe(true);
    expect(p.intervalsDiffer).toBe(false);
    const q = pairOf(leg("binance"), leg("hyperliquid"));
    expect(q.mixedKinds).toBe(true);
    expect(q.intervalsDiffer).toBe(true);
    expect(pairOf(leg("binance"), leg("bybit")).mixedKinds).toBe(false);
  });

  it("a zero spread has no direction", () => {
    const p = pairOf(leg("hyperliquid"), leg("binance"));
    expect(p.spread).toBe(0n);
    expect(p.short).toBeNull();
    expect(p.long).toBeNull();
  });
});

describe("the screener", () => {
  it("ranks every pair of verified legs by |spread|, largest first, oriented in venue order", () => {
    const s = screen(sol.legs);
    const n = sol.legs.length;
    expect(s).toHaveLength((n * (n - 1)) / 2);
    for (let i = 1; i < s.length; i++) {
      const prev = s[i - 1]!.spread < 0n ? -s[i - 1]!.spread : s[i - 1]!.spread;
      const cur = s[i]!.spread < 0n ? -s[i]!.spread : s[i]!.spread;
      expect(prev >= cur).toBe(true);
    }
    for (const p of s) {
      if (p.short) expect(BigInt(p.short.perHourWad) > BigInt(p.long!.perHourWad)).toBe(true);
    }
    // Phoenix comes first in the venue order, so it is always A.
    expect(s.filter((p) => p.b.venue === "phoenix")).toHaveLength(0);
  });

  it("leaves out a leg whose interval is only assumed", () => {
    const assumed: CgLeg = {
      ...leg("okx"),
      interval: { minutes: 480, origin: "assumed", verified: false, note: "8 h assumed" },
    };
    const s = screen([leg("phoenix"), leg("hyperliquid"), assumed]);
    expect(s.map((p) => `${p.a.venue}-${p.b.venue}`)).toEqual(["phoenix-hyperliquid"]);
  });

  it("synthetic ranking and direction", () => {
    const mk = (venue: CgLeg["venue"], wad: bigint): CgLeg => ({
      ...leg("hyperliquid"),
      venue,
      perHourWad: wad.toString(),
    });
    const s = screen([mk("hyperliquid", 10n), mk("phoenix", 40n), mk("binance", -20n)]);
    expect(s.map((p) => [p.a.venue, p.b.venue, p.spread, p.short?.venue])).toEqual([
      ["phoenix", "binance", 60n, "phoenix"],
      // A tie in |spread| goes to the venue order.
      ["phoenix", "hyperliquid", 30n, "phoenix"],
      ["binance", "hyperliquid", -30n, "hyperliquid"],
    ]);
  });

  it("Phoenix's gap for Lock the Phoenix leg, whichever side Phoenix is on", () => {
    const p = pairOf(leg("phoenix"), leg("hyperliquid"));
    expect(phoenixGap(p)?.d).toBe(p.spread);
    const q = pairOf(leg("hyperliquid"), leg("phoenix"));
    expect(phoenixGap(q)?.d).toBe(p.spread);
    expect(phoenixGap(pairOf(leg("binance"), leg("bybit")))).toBeNull();
  });

  it("pair keys from a URL", () => {
    expect(parsePairKey("phoenix-hyperliquid")).toEqual(["phoenix", "hyperliquid"]);
    for (const bad of [undefined, "", "phoenix", "phoenix-phoenix", "phoenix-drift", "a-b-c"]) {
      expect(parsePairKey(bad)).toBeNull();
    }
  });
});
