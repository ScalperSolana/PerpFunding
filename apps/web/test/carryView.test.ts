import type { Market } from "@funding/sdk";
import { describe, expect, it } from "vitest";
import {
  CARRY_SIDE,
  MAX_LINK_NOTIONAL,
  accrued,
  carryAction,
  carryFigures,
  carryHref,
  phoenixTradeHref,
  spotBuyHref,
  floatingOver,
  notionalParam,
  printsTo,
  type CarryTicket,
} from "@/lib/carry/view";

const USDC = 1_000_000n;
/** 0.001 % per hour of notional, WAD (1e18 = 100 %). */
const P001 = 10n ** 13n;

describe("the carry's swap side", () => {
  it("is Short Floating: pays the print, receives the fixed rate", () => {
    expect(CARRY_SIDE).toBe(-1);
  });
});

describe("prints to expiry", () => {
  const last = 1_797_001_200n; // 2026-12-11 15:00 UTC
  it("counts the hour in progress and every hour to the expiry boundary", () => {
    expect(printsTo(last + 3600n * 33n, last)).toBe(33);
    expect(printsTo(last + 3600n, last)).toBe(1);
  });
  it("is 0 for an expiry not after the last boundary", () => {
    expect(printsTo(last, last)).toBe(0);
    expect(printsTo(last - 3600n, last)).toBe(0);
  });
});

describe("the locked carry", () => {
  it("is N × fixed × prints, gross, and net of the opening fee", () => {
    // 10,000 USDC at 0.001 %/h for 168 prints: 0.1 USDC an hour, 16.8 USDC.
    const f = carryFigures(10_000n * USDC, P001, 2n * USDC, 168);
    expect(f.gross).toBe(16_800_000n);
    expect(f.net).toBe(14_800_000n);
    expect(f.fee).toBe(2n * USDC);
    // Simple annual, × 8,760: 8.76 %.
    expect(f.annual).toBe(P001 * 8760n);
    // Net per hour: 14.8 / (10,000 × 168) of notional.
    expect(f.netPerHour).toBe((14_800_000n * 10n ** 18n) / (10_000n * USDC * 168n));
    expect(f.netAnnual).toBe(f.netPerHour! * 8760n);
    expect(f.cost).toBe(false);
  });

  it("says a quote at or below zero locks a cost, not an income", () => {
    const f = carryFigures(10_000n * USDC, -P001, 2n * USDC, 24);
    expect(f.cost).toBe(true);
    expect(f.gross).toBe(-2_400_000n);
    expect(f.net).toBe(-4_400_000n);
    expect(f.netPerHour! < 0n).toBe(true);
    expect(carryFigures(10_000n * USDC, 0n, 0n, 24).cost).toBe(true);
  });

  it("rounds toward zero, on both signs", () => {
    // 1 atom × 1 WAD-unit × 1 print: far below one atom.
    expect(accrued(1n, 1n, 1)).toBe(0n);
    expect(accrued(1n, -1n, 1)).toBe(0n);
    // 3 USDC at 0.001 %/h, 1 print: 30 atoms exactly.
    expect(accrued(3n * USDC, P001, 1)).toBe(30n);
  });

  it("has no per-hour figure with no print or no notional", () => {
    expect(carryFigures(10_000n * USDC, P001, 0n, 0).netPerHour).toBeNull();
    expect(carryFigures(0n, P001, 0n, 24).netAnnual).toBeNull();
  });
});

describe("what the floating leg paid over 7 days", () => {
  const end = 1_797_001_200;
  const at = (hoursBack: number, wad: bigint) => ({
    boundary: end - hoursBack * 3600,
    wad: wad.toString(),
  });

  it("sums the applied prints in the 168 hours ending at the last boundary", () => {
    const prints = Array.from({ length: 200 }, (_, i) => at(199 - i, P001));
    const w = floatingOver(prints, end, 10_000n * USDC, 2n * P001);
    expect(w.count).toBe(168);
    expect(w.hours).toBe(168);
    expect(w.earned).toBe(16_800_000n); // 0.1 USDC × 168
    expect(w.mean).toBe(P001);
    expect(w.fixedSame).toBe(33_600_000n); // the fixed rate over the same 168 prints
  });

  it("counts missing hours as missing, and negative prints as paid", () => {
    const prints = [at(0, P001), at(1, -3n * P001), at(5, P001)];
    const w = floatingOver(prints, end, 10_000n * USDC, P001);
    expect(w.count).toBe(3);
    expect(w.earned).toBe(-100_000n); // (1 − 3 + 1) × 0.1 USDC
    expect(w.mean).toBe(-P001 / 3n);
    expect(w.fixedSame).toBe(300_000n);
  });

  it("is empty with no print in the window", () => {
    const w = floatingOver([at(200, P001)], end, 10_000n * USDC, P001);
    expect(w).toMatchObject({ count: 0, earned: 0n, mean: null, fixedSame: 0n });
  });
});

describe("the link to the ticket", () => {
  it("carries the notional as the Trade page reads it", () => {
    expect(notionalParam(10_000n * USDC)).toBe("10000");
    expect(notionalParam(1_500_000n)).toBe("1.5");
    expect(notionalParam(1n)).toBe("0.000001");
    expect(notionalParam(MAX_LINK_NOTIONAL)).toMatch(/^\d{1,7}(\.\d{1,6})?$/);
  });

  it("names the market, Short Floating, the notional and the expiry", () => {
    expect(carryHref("SOL", 2_500n * USDC, 1_797_120_000n)).toBe(
      "/app/trade?market=SOL&side=short&notional=2500&expiry=1797120000",
    );
  });
});

describe("Lock the carry", () => {
  const G = 1_797_001_200n;
  const MIN_NAV = 100_000n * USDC;
  const market = (over: Partial<Market> = {}) =>
    ({
      status: "Live",
      flags: 0,
      genesisBoundary: G,
      lastK: 30,
      openPositions: 0,
      params: { warmupPrints: 24, minNavToOpen: MIN_NAV, ...over.params },
      ...over,
    }) as unknown as Market;
  const fresh = G + 3600n * 30n + 60n;
  const lock = (m: Market | null, pool = { nav: 150_000n * USDC, maxLong: 0n, maxShort: 0n }) => ({
    mvp: true,
    network: "devnet",
    chain: { now: fresh, config: { flags: 0 }, market: m },
    stale: false,
    error: null,
    math: "ready" as const,
    pool,
  });
  const room = { nav: 150_000n * USDC, maxLong: 50_000n * USDC, maxShort: 20_000n * USDC };
  const expiry = G + 3600n * 66n;
  const ok: CarryTicket = {
    notional: 10_000n * USDC,
    expiry,
    quoted: true,
    pending: false,
    maxShort: 20_000n * USDC,
  };

  it("opens the ticket filled with the carry when every gate passes", () => {
    expect(carryAction("SOL", lock(market(), room), ok)).toEqual({
      kind: "open",
      href: `/app/trade?market=SOL&side=short&notional=10000&expiry=${expiry}`,
    });
  });

  it("keeps the venues gate first: warm-up says when the market opens", () => {
    const s = carryAction(
      "BTC",
      { ...lock(market({ status: "Warmup", lastK: 6 }), room) },
      { ...ok, quoted: false },
    );
    expect(s).toMatchObject({ kind: "closed", sub: "warm-up: 6 of 24 prints" });
    expect(s.kind === "closed" && s.text).toMatch(/^Opens for trading about /);
  });

  it("is closed when only Long Floating has room", () => {
    const s = carryAction("SOL", lock(market(), { ...room, maxShort: 0n }), {
      ...ok,
      maxShort: 0n,
    });
    expect(s).toMatchObject({ kind: "closed", text: "Larger than the pool can take now" });
  });

  it("is closed above what Short Floating can open at this expiry", () => {
    const s = carryAction("SOL", lock(market(), room), { ...ok, notional: 25_000n * USDC });
    expect(s).toEqual({
      kind: "closed",
      text: "Larger than the pool can take now",
      sub: "Short Floating opens at most 20,000 USDC at this expiry",
    });
  });

  it("is closed without a Short Floating quote, and waits while a print is pending", () => {
    expect(
      carryAction("SOL", lock(market(), room), {
        ...ok,
        quoted: false,
        quoteError: "Above the cap",
      }),
    ).toEqual({
      kind: "closed",
      text: "No Short Floating quote for this size and expiry",
      sub: "Above the cap",
    });
    expect(
      carryAction("SOL", lock(market(), room), {
        ...ok,
        quoted: false,
        pending: true,
        maxShort: null,
      }),
    ).toEqual({ kind: "closed", text: "Waiting for this hour's rate" });
  });

  it("skips the size check while it was not computed (a print pending)", () => {
    expect(carryAction("SOL", lock(market(), room), { ...ok, maxShort: null }).kind).toBe("open");
  });

  it("needs a notional the link can carry and an expiry", () => {
    const at = (t: Partial<CarryTicket>) =>
      carryAction("SOL", lock(market(), room), { ...ok, ...t });
    expect(at({ notional: null })).toMatchObject({ kind: "closed", text: "Enter a notional" });
    expect(at({ notional: 0n })).toMatchObject({ kind: "closed", text: "Enter a notional" });
    expect(at({ notional: MAX_LINK_NOTIONAL + 1n, maxShort: null })).toMatchObject({
      kind: "closed",
      text: "Notional too large",
    });
    expect(at({ expiry: null })).toMatchObject({ kind: "closed", text: "No expiry open" });
  });

  it("is closed for HYPE and before the network answers", () => {
    expect(carryAction("HYPE", { ...lock(null, room), mvp: false }, ok)).toMatchObject({
      kind: "closed",
      text: "Not tradable",
    });
    expect(carryAction("SOL", { ...lock(market(), room), chain: null }, ok)).toEqual({
      kind: "loading",
    });
  });
});

describe("the legs' venue links", () => {
  it("buys spot on Jupiter from USDC into each market's mint", () => {
    expect(spotBuyHref("SOL")).toBe(
      "https://jup.ag/swap?sell=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&buy=So11111111111111111111111111111111111111112",
    );
    expect(spotBuyHref("ETH")).toContain("buy=7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs");
    expect(spotBuyHref("BTC")).toContain("buy=3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh");
    expect(spotBuyHref("HYPE")).toBeNull();
  });

  it("shorts the perp on Phoenix's own market page", () => {
    expect(phoenixTradeHref("SOL")).toBe("https://www.phoenix.trade/SOL");
  });
});
