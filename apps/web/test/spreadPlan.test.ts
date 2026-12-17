import { describe, expect, it } from "vitest";
import { pctPerIntervalToWadPerHour } from "@/lib/spread/math";
import { FEE_DEFAULTS, defaultPlanText, parsePlan, plan } from "@/lib/spread/plan";

const pct = (s: string) => pctPerIntervalToWadPerHour(s, 3600);
const USDC = 1_000_000n;

describe("planner inputs", () => {
  it("the defaults parse: $10,000, 168 h, 3.5 and 4.5 bps, 2 bps slippage, 3×", () => {
    const p = parsePlan(defaultPlanText());
    expect(p).toEqual({
      ok: true,
      value: {
        notional: 10_000n * USDC,
        hours: 168n,
        feeBps: { a: 35_000n, b: 45_000n },
        slippageBps: 20_000n,
        leverage: { a: 30_000n, b: 30_000n },
      },
    });
    expect(FEE_DEFAULTS.phoenix.url).toMatch(/^https:\/\/docs\.phoenix\.trade\//);
    expect(FEE_DEFAULTS.hyperliquid.url).toMatch(/^https:\/\/hyperliquid\.gitbook\.io\//);
    // A venue whose fee was not checked says so and links nothing.
    expect(FEE_DEFAULTS.binance).toMatchObject({
      url: null,
      source: expect.stringMatching(/not checked/),
    });
    expect(defaultPlanText("binance", "okx")).toMatchObject({ feeA: "5", feeB: "5" });
  });

  it("refuses bad values field by field, never coerces", () => {
    const p = parsePlan({
      notional: "0",
      hours: "1.5",
      feeA: "-1",
      feeB: "101",
      slippage: "1e2",
      levA: "0.5",
      levB: "51",
    });
    expect(p.ok).toBe(false);
    expect(Object.keys(p.ok ? {} : p.errors).sort()).toEqual(
      ["feeA", "feeB", "hours", "levA", "levB", "notional", "slippage"].sort(),
    );
    expect(parsePlan({ ...defaultPlanText(), hours: "8761" }).ok).toBe(false);
    expect(parsePlan({ ...defaultPlanText(), feeA: "0.00001" }).ok).toBe(false);
    expect(parsePlan({ ...defaultPlanText(), feeA: "0", slippage: "0" }).ok).toBe(true);
  });
});

describe("the plan at the current spread (indicative floating carry)", () => {
  const v = (() => {
    const p = parsePlan(defaultPlanText());
    if (!p.ok) throw new Error("defaults");
    return p.value;
  })();

  it("SOL on 2026-12-13 08:00 (d = +0.00046217 %/h): short Phoenix, long Hyperliquid; costs exceed the carry", () => {
    const r = plan(4_621_700_000_000n, v);
    expect(r.direction).toEqual({ phoenix: "short", hyperliquid: "long", swap: "short_floating" });
    // $10,000 × 0.00046217 % = $0.046217 an hour, floored to atoms; × 168 h = $7.764456.
    expect(r.grossPerHour).toBe(46_217n);
    expect(r.gross).toBe(7_764_456n);
    // Fees: 2 × $3.50 + 2 × $4.50 = $16; slippage 4 × $2 = $8.
    expect(r.net.perpFees).toBe(16n * USDC);
    expect(r.net.slippage).toBe(8n * USDC);
    expect(r.net.net).toBe(7_764_456n - 24n * USDC);
    expect(r.net.net < 0n).toBe(true);
    // $24 / $0.046217 an hour = 519.29 → 520 hours.
    expect(r.breakEven).toBe(520n);
    // Margin at 3× on both venues.
    expect(r.net.capital).toBe(6_666_666_668n);
  });

  it("A.1's spread (+0.0060 %/h) carries $0.60 an hour, $100.80 over 168 h", () => {
    const r = plan(pct("0.0060"), v);
    expect(r.grossPerHour).toBe(600_000n);
    expect(r.gross).toBe(100_800_000n);
    expect(r.net.net).toBe(100_800_000n - 24n * USDC);
    expect(r.breakEven).toBe(40n);
  });

  it("A.2's negative spread is the mirror: long Phoenix, short Hyperliquid, same carry", () => {
    const r = plan(-pct("0.0060"), v);
    expect(r.direction).toEqual({ phoenix: "long", hyperliquid: "short", swap: "long_floating" });
    expect(r.gross).toBe(100_800_000n);
  });

  it("d = 0: no strategy, no carry, no break-even", () => {
    const r = plan(0n, v);
    expect(r.direction).toBeNull();
    expect(r.gross).toBe(0n);
    expect(r.breakEven).toBeNull();
  });
});
