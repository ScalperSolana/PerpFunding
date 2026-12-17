import { describe, expect, it } from "vitest";
import {
  LEG_GRACE_S,
  SIGN_CONVENTION,
  WAD,
  beyondCap,
  boundaryAt,
  breakEvenHours,
  bpsOf,
  coingeckoStale,
  decimalToScaled,
  direction,
  floatingCarry,
  fractionPerIntervalToWadPerHour,
  latestPaired,
  legFreshness,
  lockedCashflow,
  netModel,
  normalizeSign,
  pairHours,
  pctPerIntervalToWadPerHour,
  scaledToDecimal,
  simpleApr,
  spreadWad,
  swapCashflow,
  swapSide,
  wadToPctString,
  type LegPrint,
} from "@/lib/spread/math";

// PF-SPREAD-001 §12.1 vectors that apply to S1 (read-only): conversion, sign, pairing, spread,
// truth table, and the §9.2 model with Appendix A's worked examples.

const USDC = 1_000_000n;
/** percent per hour → WAD, for readable vectors. */
const pct = (s: string) => pctPerIntervalToWadPerHour(s, 3600);
const H = 1797148800; // 2026-12-13 08:00 UTC, an hour both venues printed
const leg = (boundary: number, wad: bigint, late = false): LegPrint => ({
  boundary,
  wad,
  observedAt: boundary + 1,
  late,
});

describe("decimal strings", () => {
  it("scale exactly and refuse lost digits", () => {
    expect(decimalToScaled("0.0000074083", 18)).toBe(7_408_300_000_000n);
    expect(decimalToScaled("-1.5", 2)).toBe(-150n);
    expect(decimalToScaled("3.50", 1)).toBe(35n); // trailing zero beyond is fine
    expect(() => decimalToScaled("3.55", 1)).toThrow(/more than 1 decimals/);
    for (const bad of ["1e-5", "+1", " 1", "1.", ".5", "", "NaN", "0x10"]) {
      expect(() => decimalToScaled(bad, 18)).toThrow(/not a decimal/);
    }
  });

  it("print back exactly", () => {
    expect(scaledToDecimal(7_408_300_000_000n, 16)).toBe("0.00074083");
    expect(scaledToDecimal(-350_000_000_000n, 16)).toBe("-0.000035");
    expect(scaledToDecimal(0n, 16)).toBe("0");
    expect(scaledToDecimal(10n ** 16n, 16)).toBe("1");
  });
});

describe("§3.2 normalisation to WAD per hour", () => {
  it("CoinGecko's Hyperliquid 0.00125 % per hour is 12,500,000,000,000 WAD", () => {
    expect(pctPerIntervalToWadPerHour("0.00125", 3600)).toBe(12_500_000_000_000n);
  });

  it("0.0100 % per 8 hours is 0.00125 % per hour, 12.5e12 WAD", () => {
    expect(pctPerIntervalToWadPerHour("0.0100", 8 * 3600)).toBe(12_500_000_000_000n);
  });

  it("0.0100 % per hour is 1e14 WAD (§3.1)", () => {
    expect(pct("0.0100")).toBe(10n ** 14n);
  });

  it("negative rates convert with their sign, truncating toward zero", () => {
    expect(pctPerIntervalToWadPerHour("-0.0100", 8 * 3600)).toBe(-12_500_000_000_000n);
    // 1e-16 % per 7 h: 1 WAD per 7 h, below 1 WAD per hour; truncates to 0 either sign.
    expect(pctPerIntervalToWadPerHour("0.0000000000000001", 7 * 3600)).toBe(0n);
    expect(pctPerIntervalToWadPerHour("-0.0000000000000001", 7 * 3600)).toBe(0n);
  });

  it("Hyperliquid's fraction per hour × 1e18, exact to 18 decimals (high precision)", () => {
    expect(fractionPerIntervalToWadPerHour("0.0000074083", 3600)).toBe(7_408_300_000_000n);
    expect(fractionPerIntervalToWadPerHour("0.0000125", 3600)).toBe(12_500_000_000_000n);
    expect(fractionPerIntervalToWadPerHour("-0.000000000000000001", 3600)).toBe(-1n);
    expect(fractionPerIntervalToWadPerHour("0.123456789012345678", 3600)).toBe(
      123_456_789_012_345_678n,
    );
    expect(() => fractionPerIntervalToWadPerHour("0.1234567890123456789", 3600)).toThrow();
  });

  it("the same rate in percent and in fraction gives the same WAD", () => {
    expect(pctPerIntervalToWadPerHour("0.00074083", 3600)).toBe(
      fractionPerIntervalToWadPerHour("0.0000074083", 3600),
    );
  });

  it("refuses a bad interval rather than assume hourly", () => {
    for (const iv of [0, -3600, 1.5, Number.NaN, 8 * 86_400]) {
      expect(() => pctPerIntervalToWadPerHour("0.01", iv)).toThrow(/interval/);
    }
  });

  it("WAD back to percent per hour is exact", () => {
    expect(wadToPctString(12_030_000_000_000n)).toBe("0.001203");
    expect(wadToPctString(-60_000_000_000_000n)).toBe("-0.006");
  });
});

describe("§3.3 sign normalisation", () => {
  it("both venues already use 'positive: longs pay shorts': identity", () => {
    expect(SIGN_CONVENTION.phoenix).toBe("longs_pay_positive");
    expect(SIGN_CONVENTION.hyperliquid).toBe("longs_pay_positive");
    expect(normalizeSign(5n, SIGN_CONVENTION.phoenix)).toBe(5n);
    expect(normalizeSign(-5n, SIGN_CONVENTION.hyperliquid)).toBe(-5n);
  });

  it("a venue with the opposite convention is inverted before it enters the stream", () => {
    expect(normalizeSign(5n, "shorts_pay_positive")).toBe(-5n);
    expect(normalizeSign(-5n, "shorts_pay_positive")).toBe(5n);
  });
});

describe("§3.3 canonical spread d = Phoenix − Hyperliquid", () => {
  it("positive, negative, zero (Appendix A.1, A.2)", () => {
    expect(spreadWad(pct("0.0100"), pct("0.0040"))).toBe(pct("0.0060"));
    expect(spreadWad(pct("0.0020"), pct("0.0080"))).toBe(-pct("0.0060"));
    expect(spreadWad(pct("0.0050"), pct("0.0050"))).toBe(0n);
  });

  it("never flips its order: the larger venue does not move first", () => {
    const a = pct("0.0010");
    const b = pct("0.0030");
    expect(spreadWad(a, b)).toBe(-pct("0.0020"));
    expect(spreadWad(b, a)).toBe(pct("0.0020"));
  });

  it("extreme rates (±100 % per hour) stay exact in bigint", () => {
    expect(spreadWad(WAD, -WAD)).toBe(2n * WAD);
  });

  it("cap check flags |d| beyond the cap and does not clip", () => {
    const cap = pct("0.04");
    expect(beyondCap(cap, cap)).toBe(false);
    expect(beyondCap(cap + 1n, cap)).toBe(true);
    expect(beyondCap(-cap - 1n, cap)).toBe(true);
    expect(() => beyondCap(1n, -1n)).toThrow();
  });

  it("simple APR is × 8,760, signed", () => {
    expect(simpleApr(pct("0.0060"))).toBe(pct("52.56"));
    expect(simpleApr(-pct("0.0060"))).toBe(-pct("52.56"));
  });
});

describe("§4.5 / §7.1 same-boundary pairing", () => {
  const from = H - 3 * 3600;

  it("pairs only identical boundaries and computes d per hour", () => {
    const rows = pairHours(
      [leg(from, 10n), leg(from + 3600, 20n)],
      [leg(from, 4n), leg(from + 3600, 25n)],
      from,
      from + 3600,
    );
    expect(rows).toEqual([
      expect.objectContaining({ boundary: from, status: "paired", spread: 6n }),
      expect.objectContaining({ boundary: from + 3600, status: "paired", spread: -5n }),
    ]);
  });

  it("a sign flip between hours is kept as is", () => {
    const rows = pairHours(
      [leg(from, 10n), leg(from + 3600, 10n)],
      [leg(from, 4n), leg(from + 3600, 16n)],
      from,
      from + 3600,
    );
    expect(rows.map((r) => (r.status === "paired" ? r.spread : null))).toEqual([6n, -6n]);
  });

  it("a missing leg leaves the hour pending: never zero, never the previous hour", () => {
    const rows = pairHours(
      [leg(from, 10n), leg(from + 3600, 11n), leg(from + 7200, 12n)],
      [leg(from, 4n)],
      from,
      from + 10_800,
    );
    expect(rows.map((r) => [r.status, r.status === "pending" ? r.reason : null])).toEqual([
      ["paired", null],
      ["pending", "hyperliquid_missing"],
      ["pending", "hyperliquid_missing"],
      ["pending", "both_missing"],
    ]);
    const second = rows[1]!;
    expect(second.status === "pending" && second.hyperliquid).toBeNull();
    expect(second.status === "pending" && second.phoenix?.wad).toBe(11n);
  });

  it("a missing Phoenix leg is pending too", () => {
    const rows = pairHours([], [leg(from, 4n)], from, from);
    expect(rows[0]).toMatchObject({ status: "pending", reason: "phoenix_missing", phoenix: null });
  });

  it("a late leg pairs, flagged late", () => {
    const rows = pairHours([leg(from, 10n, true)], [leg(from, 4n)], from, from);
    expect(rows[0]).toMatchObject({ status: "paired", spread: 6n, phoenix: { late: true } });
  });

  it("two prints in one hour are neither summed nor chosen between", () => {
    const rows = pairHours(
      [leg(from, 10n)],
      [leg(from, 4n), { ...leg(from, 5n), observedAt: from + 1800 }],
      from,
      from,
    );
    expect(rows[0]).toMatchObject({
      status: "pending",
      reason: "hyperliquid_duplicate",
      hyperliquid: null,
    });
    const rows2 = pairHours([leg(from, 1n), leg(from, 1n)], [leg(from, 4n)], from, from);
    expect(rows2[0]).toMatchObject({ status: "pending", reason: "phoenix_duplicate" });
  });

  it("refuses an off-hour boundary or range", () => {
    expect(() => pairHours([leg(from + 1, 1n)], [], from, from)).toThrow(/not on the hour/);
    expect(() => pairHours([], [], from + 1, from + 3601)).toThrow(/bad range/);
    expect(() => pairHours([], [], from + 3600, from)).toThrow(/bad range/);
  });

  it("latestPaired skips trailing pending hours", () => {
    const rows = pairHours(
      [leg(from, 10n), leg(from + 3600, 9n)],
      [leg(from, 4n)],
      from,
      from + 3600,
    );
    expect(latestPaired(rows)).toMatchObject({ boundary: from, spread: 6n });
    expect(latestPaired(pairHours([], [], from, from))).toBeNull();
  });
});

describe("§4.6 freshness", () => {
  it("current, awaiting inside the grace window, stale after it", () => {
    expect(boundaryAt(H + 59)).toBe(H);
    expect(legFreshness(H, H + 10)).toBe("current");
    expect(legFreshness(H - 3600, H + LEG_GRACE_S - 1)).toBe("awaiting");
    expect(legFreshness(H - 3600, H + LEG_GRACE_S)).toBe("stale");
    expect(legFreshness(H - 7200, H + 10)).toBe("stale");
    expect(legFreshness(null, H)).toBe("stale");
  });

  it("CoinGecko is stale past 12 minutes or without a snapshot time", () => {
    expect(coingeckoStale(H, H + 720)).toBe(false);
    expect(coingeckoStale(H, H + 721)).toBe(true);
    expect(coingeckoStale(null, H)).toBe(true);
  });
});

describe("§9.1 truth table", () => {
  it("d > 0: SHORT Phoenix, LONG Hyperliquid, Short Floating", () => {
    expect(direction(1n)).toEqual({
      phoenix: "short",
      hyperliquid: "long",
      swap: "short_floating",
    });
    expect(swapSide(1n)).toBe(-1n);
  });

  it("d < 0: LONG Phoenix, SHORT Hyperliquid, Long Floating", () => {
    expect(direction(-1n)).toEqual({
      phoenix: "long",
      hyperliquid: "short",
      swap: "long_floating",
    });
    expect(swapSide(-1n)).toBe(1n);
  });

  it("d = 0: no strategy", () => {
    expect(direction(0n)).toBeNull();
    expect(swapSide(0n)).toBe(0n);
  });
});

describe("§3.4, §3.5 cash flows and Appendix A", () => {
  const N = 10_000n * USDC;

  it("A.1: d = +0.0060 %/h on $10,000 carries $0.60 an hour; with f = +0.0045 the lock is +$0.45", () => {
    const d = pct("0.0100") - pct("0.0040");
    expect(floatingCarry(N, d, 1n)).toBe(600_000n);
    const f = pct("0.0045");
    // Short Floating pays the floating spread and receives f.
    expect(swapCashflow(N, -1n, d, f, 1n)).toBe(-150_000n);
    expect(floatingCarry(N, d, 1n) + swapCashflow(N, -1n, d, f, 1n)).toBe(450_000n);
    expect(lockedCashflow(N, d, f, 1n)).toBe(450_000n);
  });

  it("A.2: d = −0.0060 %/h; Long Floating with f = −0.0045 also locks +$0.45 an hour", () => {
    const d = pct("0.0020") - pct("0.0080");
    expect(floatingCarry(N, d, 1n)).toBe(600_000n);
    const f = -pct("0.0045");
    expect(floatingCarry(N, d, 1n) + swapCashflow(N, 1n, d, f, 1n)).toBe(450_000n);
    expect(lockedCashflow(N, d, f, 1n)).toBe(450_000n);
  });

  it("the locked flow is a payment when f has the other sign (§9.2: signed, not a yield)", () => {
    expect(lockedCashflow(N, pct("0.0060"), -pct("0.0010"), 1n)).toBe(-100_000n);
  });

  it("A.3: $0.45 an hour for 7 days is $75.60 gross; $38 of costs leave $37.60", () => {
    const gross = lockedCashflow(N, pct("0.0060"), pct("0.0045"), 168n);
    expect(gross).toBe(75_600_000n);
    const r = netModel({
      notional: N,
      hours: 168n,
      gross,
      feeBps: { a: 0n, b: 0n },
      slippageBps: 0n,
      spreadFees: 0n,
      otherCosts: 38n * USDC,
      leverage: { a: 10_000n, b: 10_000n },
      extraCapital: 0n,
    });
    expect(r.net).toBe(37_600_000n);
    expect(r.costs).toBe(38n * USDC);
    // Capital at 1×: $20,000; 37.60 / 20,000 × 8760 / 168 = 9.8028...%.
    expect(r.capital).toBe(20_000n * USDC);
    expect(r.netAprOnCapital).toBe((37_600_000n * WAD * 8760n) / (20_000n * USDC * 168n));
  });

  it("fees are taken on two fills per venue and slippage on four, rounded up", () => {
    // 3.5 bps and 4.5 bps on $10,000: $3.50 and $4.50 a fill.
    expect(bpsOf(N, 35_000n)).toBe(3_500_000n);
    expect(bpsOf(1n, 1n)).toBe(1n); // a fraction of an atom rounds up
    const r = netModel({
      notional: N,
      hours: 24n,
      gross: 0n,
      feeBps: { a: 35_000n, b: 45_000n },
      slippageBps: 10_000n,
      spreadFees: 0n,
      otherCosts: 0n,
      leverage: { a: 30_000n, b: 30_000n },
      extraCapital: 0n,
    });
    expect(r.perpFees).toBe(16_000_000n);
    expect(r.slippage).toBe(4_000_000n);
    expect(r.net).toBe(-20_000_000n);
    // $10,000 at 3× on each venue: ceil(3,333.333334) twice.
    expect(r.capital).toBe(6_666_666_668n);
  });

  it("refuses non-positive hours or leverage", () => {
    const base = {
      notional: N,
      hours: 1n,
      gross: 0n,
      feeBps: { a: 0n, b: 0n },
      slippageBps: 0n,
      spreadFees: 0n,
      otherCosts: 0n,
      leverage: { a: 10_000n, b: 10_000n },
      extraCapital: 0n,
    };
    expect(() => netModel({ ...base, hours: 0n })).toThrow();
    expect(() => netModel({ ...base, leverage: { a: 0n, b: 1n } })).toThrow();
  });

  it("break-even hours at a constant spread", () => {
    // $0.60 an hour against $16 of fees: 26.67 → 27 hours.
    expect(breakEvenHours(N, pct("0.0060"), 16n * USDC)).toBe(27n);
    expect(breakEvenHours(N, -pct("0.0060"), 16n * USDC)).toBe(27n);
    expect(breakEvenHours(N, 0n, 16n * USDC)).toBeNull();
    expect(breakEvenHours(N, pct("0.0060"), 0n)).toBe(0n);
  });
});
