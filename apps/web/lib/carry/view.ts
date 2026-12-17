/**
 * The maths of the "Fixed carry" screen (/app/carry; 06 §6.5 "Fixed carry", Q144). A carry has
 * three legs on the same notional N: buy spot, short the Phoenix perp (it receives the funding
 * print while the print is positive), and open Short Floating here (pays the print, receives the
 * fixed rate). Per print the swap pays N × (fixed − print) and the short perp receives
 * N × print, so the funding legs sum to N × fixed: a fixed income per hour, approximately (the
 * differences are 01 §1.1 rule 1's).
 *
 * Pure, for tests; no zod, no request, so client modules may import it. Rates are WAD per hour
 * (1e18 = 100 % of notional), amounts USDC atoms (1e-6 USDC); bigint throughout (engineering-rules
 * §4), each division named (`divTrunc`, toward zero, ADR-0003 naming).
 */

import { HOURS_PER_YEAR } from "@funding/feed-client";
import { divTrunc } from "@funding/quant/fixed";
import { WAD } from "@funding/sdk";
import { usdcFloor } from "@/lib/money";
import { lockState, type LockInput, type LockState } from "@/lib/venues/view";

/** The swap side of the carry: pays the floating print, receives the fixed rate (01 §1.1). */
export const CARRY_SIDE = -1 as const;
export const CARRY_SIDE_NAME = "Short Floating";

const HOUR = 3600n;
const ATOMS_PER_USDC = 1_000_000n;
/** The Trade page reads `?notional=` with at most 7 whole digits (app/app/trade/page.tsx). */
export const MAX_LINK_NOTIONAL = 10_000_000n * ATOMS_PER_USDC - 1n;

/**
 * Prints a position opened now earns through `expiry`: the hour in progress (01 §1.1 rule 4)
 * and every hour to the expiry boundary, `(expiry − last applied boundary) / 3600`, as the Trade
 * ticket counts them. 0 when the expiry is not after the last boundary.
 */
export function printsTo(expiry: bigint, lastBoundary: bigint): number {
  return expiry > lastBoundary ? Number((expiry - lastBoundary) / HOUR) : 0;
}

/** USDC atoms a rate earns on `notional` over `prints` hours: N × rate × prints / WAD, toward zero. */
export function accrued(notional: bigint, ratePerHourWad: bigint, prints: number): bigint {
  return divTrunc(notional * ratePerHourWad * BigInt(prints), WAD);
}

export interface CarryFigures {
  /** The Short Floating quote, WAD per hour: the rate the carry locks. */
  fixedRate: bigint;
  /** `fixedRate × 8,760`, simple, not compounded. */
  annual: bigint;
  prints: number;
  /** N × fixed × prints / WAD, USDC atoms, before the opening fee. */
  gross: bigint;
  /** The opening fee, USDC atoms (the quote's). */
  fee: bigint;
  /** gross − fee. */
  net: bigint;
  /** net per hour as a fraction of N, WAD: net × WAD / (N × prints). Null with no print or N. */
  netPerHour: bigint | null;
  /** `netPerHour × 8,760`, simple. */
  netAnnual: bigint | null;
  /** The quote is at or below zero: the carry locks a cost, not an income. */
  cost: boolean;
}

/** The locked carry for a quote: the fixed rate on N to expiry, gross and net of the opening fee. */
export function carryFigures(
  notional: bigint,
  fixedRate: bigint,
  fee: bigint,
  prints: number,
): CarryFigures {
  const gross = accrued(notional, fixedRate, prints);
  const net = gross - fee;
  const basis = notional * BigInt(prints);
  const netPerHour = basis > 0n ? divTrunc(net * WAD, basis) : null;
  return {
    fixedRate,
    annual: fixedRate * HOURS_PER_YEAR,
    prints,
    gross,
    fee,
    net,
    netPerHour,
    netAnnual: netPerHour === null ? null : netPerHour * HOURS_PER_YEAR,
    cost: fixedRate <= 0n,
  };
}

export interface FloatingWindow {
  /** Prints in the window. Below `hours` when Phoenix's history misses some. */
  count: number;
  hours: number;
  /** Σ N × print / WAD over the window: what a short perp of N received, USDC atoms. */
  earned: bigint;
  /** Mean print per hour over the prints present, WAD, toward zero. Null with none. */
  mean: bigint | null;
  /** The fixed rate over the same number of prints, N × fixed × count / WAD. */
  fixedSame: bigint;
}

/**
 * What the floating leg paid a short perp of `notional` over the `hours` hours ending at
 * `endBoundary` (inclusive), from applied prints: the comparison beside the locked rate.
 * Missing hours are not filled; `count` says how many prints there were.
 */
export function floatingOver(
  prints: readonly { boundary: number; wad: string }[],
  endBoundary: number,
  notional: bigint,
  fixedRate: bigint,
  hours = 168,
): FloatingWindow {
  const from = endBoundary - hours * 3600;
  let sum = 0n;
  let count = 0;
  for (const p of prints) {
    if (p.boundary > from && p.boundary <= endBoundary) {
      sum += BigInt(p.wad);
      count++;
    }
  }
  return {
    count,
    hours,
    earned: divTrunc(notional * sum, WAD),
    mean: count === 0 ? null : divTrunc(sum, BigInt(count)),
    fixedSame: accrued(notional, fixedRate, count),
  };
}

/** `atoms` as the Trade page's `?notional=`: plain digits, a point only for a fraction. */
export function notionalParam(atoms: bigint): string {
  const whole = atoms / ATOMS_PER_USDC;
  const frac = (atoms % ATOMS_PER_USDC).toString().padStart(6, "0").replace(/0+$/, "");
  return frac === "" ? whole.toString() : `${whole}.${frac}`;
}

/** A swap side: +1 Long Floating (receives the print), −1 Short Floating (pays it). */
export type SwapSide = 1 | -1;
export const SIDE_NAME: Record<SwapSide, string> = { 1: "Long Floating", [-1]: "Short Floating" };

/** The Trade ticket filled with one swap: market, side, notional and expiry. */
export function ticketHref(
  symbol: string,
  side: SwapSide,
  notional: bigint,
  expiry: bigint,
): string {
  const q = new URLSearchParams({
    market: symbol,
    side: side === -1 ? "short" : "long",
    notional: notionalParam(notional),
    expiry: expiry.toString(),
  });
  return `/app/trade?${q.toString()}`;
}

/** The Trade ticket filled with the carry's swap: market, Short Floating, notional and expiry. */
export function carryHref(symbol: string, notional: bigint, expiry: bigint): string {
  return ticketHref(symbol, CARRY_SIDE, notional, expiry);
}

/** The carry's ticket inputs and what the program's code made of them. */
export interface CarryTicket {
  /** Parsed notional, USDC atoms; null when the field is not a valid amount. */
  notional: bigint | null;
  /** The chosen valid expiry; null when the market offers none. */
  expiry: bigint | null;
  /** The Short Floating quote succeeded for these inputs. */
  quoted: boolean;
  /** Why it did not, in words. */
  quoteError?: string | undefined;
  /** A print is pending: the quote and the size check wait for it. */
  pending: boolean;
  /**
   * The largest Short Floating notional that passes every open check at this expiry now
   * (`maxOpenNotional`), or null when not computed (a print pending).
   */
  maxShort: bigint | null;
}

/**
 * Whether "Lock the carry" opens the Trade ticket. First every gate of "Lock this rate"
 * (`lockState`: network, market state, warm-up, the pool's minimum and room), then the carry's
 * own: a valid notional the Trade link can carry, a Short Floating quote for this size and
 * expiry, and a size within what Short Floating can open now. The ticket checks everything
 * again before a signature.
 */
export function carryAction(symbol: string, lock: LockInput, t: CarryTicket): LockState {
  return ticketAction(symbol, CARRY_SIDE, lock, {
    notional: t.notional,
    expiry: t.expiry,
    quoted: t.quoted,
    quoteError: t.quoteError,
    pending: t.pending,
    max: t.maxShort,
  });
}

/** A ticket for one side: as `CarryTicket`, with `max` the largest notional of that side. */
export interface SideTicket {
  notional: bigint | null;
  expiry: bigint | null;
  quoted: boolean;
  quoteError?: string | undefined;
  pending: boolean;
  max: bigint | null;
}

/**
 * `carryAction` for either side: every gate of "Lock this rate", then a valid notional the link
 * can carry, an expiry, a quote of `side` for this size and expiry, and a size within what that
 * side can open now. Used by "Lock the carry" (Short Floating) and the spread planner's "Lock
 * the Phoenix leg" (either side, 06 §6.5 "Spread markets").
 */
export function ticketAction(
  symbol: string,
  side: SwapSide,
  lock: LockInput,
  t: SideTicket,
): LockState {
  const name = SIDE_NAME[side];
  const s = lockState(symbol, lock);
  if (s.kind !== "open") return s;
  if (t.notional === null || t.notional <= 0n) {
    return { kind: "closed", text: "Enter a notional", sub: "a USDC amount above zero" };
  }
  if (t.notional > MAX_LINK_NOTIONAL) {
    return { kind: "closed", text: "Notional too large", sub: "at most 9,999,999 USDC here" };
  }
  if (t.expiry === null) {
    return { kind: "closed", text: "No expiry open", sub: "the market offers no expiry now" };
  }
  if (!t.quoted) {
    if (t.pending) return { kind: "closed", text: "Waiting for this hour's rate" };
    return {
      kind: "closed",
      text: `No ${name} quote for this size and expiry`,
      ...(t.quoteError ? { sub: t.quoteError } : {}),
    };
  }
  if (t.max !== null && t.notional > t.max) {
    return {
      kind: "closed",
      text: "Larger than the pool can take now",
      sub:
        t.max > 0n
          ? `${name} opens at most ${usdcFloor(t.max, 0)} USDC at this expiry`
          : `no ${name} size passes the open checks at this expiry`,
    };
  }
  return { kind: "open", href: ticketHref(symbol, side, t.notional, t.expiry) };
}

/** Solana mints, checked against Jupiter's token list (lite-api.jup.ag/tokens/v2) on 2026-12-13. */
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/**
 * Where leg 1 buys spot: a Jupiter swap from USDC, per carry market. BTC and ETH are the
 * Solana-wrapped tokens with the most liquidity on Jupiter that day (Wormhole Portal). The URL
 * format (`jup.ag/swap?sell=…&buy=…`) was opened headless and showed the pair.
 */
export const SPOT_BUY: Record<string, { token: string; mint: string; venue: "Jupiter" }> = {
  SOL: { token: "SOL", mint: "So11111111111111111111111111111111111111112", venue: "Jupiter" },
  ETH: {
    token: "ETH (Portal)",
    mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
    venue: "Jupiter",
  },
  BTC: {
    token: "WBTC (Portal)",
    mint: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh",
    venue: "Jupiter",
  },
};

export function spotBuyHref(symbol: string): string | null {
  const s = SPOT_BUY[symbol];
  return s ? `https://jup.ag/swap?sell=${USDC_MINT}&buy=${s.mint}` : null;
}

/** Phoenix's own trade page for a market (`www.phoenix.trade/SOL`; checked 2026-12-13). */
export const phoenixTradeHref = (symbol: string) =>
  `https://www.phoenix.trade/${encodeURIComponent(symbol)}`;
