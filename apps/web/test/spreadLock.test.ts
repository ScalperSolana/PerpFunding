import type { Market } from "@funding/sdk";
import { describe, expect, it } from "vitest";
import { carryHref, ticketAction, ticketHref, type SideTicket } from "@/lib/carry/view";
import { phoenixLegSide, phoenixLock } from "@/lib/spread/lock";
import { pctPerIntervalToWadPerHour } from "@/lib/spread/math";

// "Lock the Phoenix leg" (06 §6.5 "Spread markets"; founder decision 2026-12-13, Q145).

const USDC = 1_000_000n;
const pct = (s: string) => pctPerIntervalToWadPerHour(s, 3600);

describe("the button's side", () => {
  it("d > 0 (Phoenix pays more): Short Floating, with the short Phoenix perp", () => {
    expect(phoenixLegSide(1n)).toBe(-1);
    expect(phoenixLegSide(pct("0.00046217"))).toBe(-1);
  });
  it("d < 0 (Hyperliquid pays more): Long Floating, with the long Phoenix perp", () => {
    expect(phoenixLegSide(-1n)).toBe(1);
  });
  it("d = 0: no button", () => {
    expect(phoenixLegSide(0n)).toBeNull();
  });
});

describe("the prefill link", () => {
  it("is Fixed carry's link format, with the side named", () => {
    expect(ticketHref("SOL", -1, 2_500n * USDC, 1_797_120_000n)).toBe(
      carryHref("SOL", 2_500n * USDC, 1_797_120_000n),
    );
    expect(ticketHref("ETH", 1, 10_000n * USDC, 1_797_120_000n)).toBe(
      "/app/trade?market=ETH&side=long&notional=10000&expiry=1797120000",
    );
  });
});

describe("the gate", () => {
  const G = 1_797_001_200n;
  const market = (over: Partial<Market> = {}) =>
    ({
      status: "Live",
      flags: 0,
      genesisBoundary: G,
      lastK: 30,
      openPositions: 0,
      params: { warmupPrints: 24, minNavToOpen: 100_000n * USDC, ...over.params },
      ...over,
    }) as unknown as Market;
  const fresh = G + 3600n * 30n + 60n;
  const room = { nav: 150_000n * USDC, maxLong: 50_000n * USDC, maxShort: 20_000n * USDC };
  const lock = (m: Market | null, pool = room) => ({
    mvp: true,
    network: "devnet",
    chain: { now: fresh, config: { flags: 0 }, market: m },
    stale: false,
    error: null,
    math: "ready" as const,
    pool,
  });
  const expiry = G + 3600n * 66n;
  const t: SideTicket = {
    notional: 10_000n * USDC,
    expiry,
    quoted: true,
    pending: false,
    max: 50_000n * USDC,
  };

  it("a live market with room opens the ticket on the side the spread gives", () => {
    expect(ticketAction("SOL", 1, lock(market()), t)).toEqual({
      kind: "open",
      href: `/app/trade?market=SOL&side=long&notional=10000&expiry=${expiry}`,
    });
    expect(ticketAction("ETH", -1, lock(market()), { ...t, max: 20_000n * USDC })).toEqual({
      kind: "open",
      href: `/app/trade?market=ETH&side=short&notional=10000&expiry=${expiry}`,
    });
  });

  it("a market in warm-up (BTC until 18 Dec) is disabled and says when it opens", () => {
    // BTC: genesis 11 Dec 15:00 UTC, 168 warm-up prints: 18 Dec 15:00 UTC.
    const btc = market({ status: "Warmup", lastK: 40, params: { warmupPrints: 168 } as never });
    const s = ticketAction("BTC", -1, lock(btc), { ...t, quoted: false });
    expect(s).toMatchObject({ kind: "closed", sub: "warm-up: 40 of 168 prints" });
    expect(s.kind === "closed" && s.text).toBe("Opens for trading about 15:00 UTC, 18 Dec");
  });

  it("above what that side can open is closed, named by side", () => {
    expect(ticketAction("SOL", 1, lock(market()), { ...t, max: 5_000n * USDC })).toEqual({
      kind: "closed",
      text: "Larger than the pool can take now",
      sub: "Long Floating opens at most 5,000 USDC at this expiry",
    });
  });

  it("without a quote it is closed, naming the side", () => {
    expect(ticketAction("SOL", 1, lock(market()), { ...t, quoted: false })).toMatchObject({
      kind: "closed",
      text: "No Long Floating quote for this size and expiry",
    });
  });

  it("before launch or with no network answer it is closed or loading", () => {
    expect(ticketAction("SOL", 1, { ...lock(market()), network: null }, t)).toMatchObject({
      kind: "closed",
      sub: "pre-launch",
    });
    expect(ticketAction("SOL", 1, { ...lock(market()), chain: null }, t)).toEqual({
      kind: "loading",
    });
  });
});

describe("the cash flow in words", () => {
  const N = 10_000n * USDC;
  it("d > 0: Short Floating receives the fixed rate; the long Hyperliquid perp pays its print", () => {
    const r = phoenixLock(-1, N, pct("0.0010"), 500_000n, 168, pct("0.0004"));
    expect(r.lockedRate).toBe(pct("0.0010"));
    expect(r.residualRate).toBe(-pct("0.0004"));
    expect(r.combinedRate).toBe(pct("0.0006"));
    // $0.10 an hour for 168 h = $16.80, less the $0.50 fee.
    expect(r.figures.gross).toBe(16_800_000n);
    expect(r.figures.net).toBe(16_300_000n);
  });
  it("d < 0: Long Floating pays the fixed rate; the short Hyperliquid perp receives its print", () => {
    const r = phoenixLock(1, N, pct("0.0010"), 500_000n, 168, pct("0.0016"));
    expect(r.lockedRate).toBe(-pct("0.0010"));
    expect(r.residualRate).toBe(pct("0.0016"));
    expect(r.combinedRate).toBe(pct("0.0006"));
    expect(r.figures.net).toBe(-16_800_000n - 500_000n);
    expect(r.figures.cost).toBe(true);
  });
});
