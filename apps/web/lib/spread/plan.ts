/**
 * The arbitrage planner's pure half (06 §6.5 "Spread markets"; PF-SPREAD-001 §9; Q145): text
 * inputs validated into bigints, then §9.2 on the indicative floating carry. No spread market
 * exists, so there is no fixed quote `f` and no locked return: the gross is the perp pair's
 * floating carry N × |d| × H at the current spread d, which changes every hour.
 */

import { ATOMS_PER_USDC, parseUsdc } from "@funding/feed-client/money";
import type { LegVenue } from "./cg.ts";
import {
  BPS_SCALE,
  X_SCALE,
  breakEvenHours,
  decimalToScaled,
  direction,
  floatingCarry,
  netModel,
  type Direction,
  type NetResult,
} from "./math.ts";

/**
 * Taker fee per fill at each venue's base tier. Phoenix and Hyperliquid as published (read
 * 2026-12-13, sources linked); the others are an assumption, not checked against the venue, and
 * say so. All editable: a trader's tier, referral or staking discount changes them. Q145 (d).
 */
export const FEE_DEFAULTS: Record<LegVenue, { bps: string; source: string; url: string | null }> = {
  phoenix: {
    bps: "3.5",
    source: "Phoenix docs, Fees: base taker fee 3.5 bps",
    url: "https://docs.phoenix.trade/phoenix/matching-engine/fees",
  },
  hyperliquid: {
    bps: "4.5",
    source: "Hyperliquid docs, Fees: perps tier 0 taker 0.045 %",
    url: "https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees",
  },
  binance: { bps: "5", source: "assumed, not checked against Binance", url: null },
  bybit: { bps: "5.5", source: "assumed, not checked against Bybit", url: null },
  okx: { bps: "5", source: "assumed, not checked against OKX", url: null },
  pacifica: { bps: "5", source: "assumed, not checked against Pacifica", url: null },
  backpack: { bps: "5", source: "assumed, not checked against Backpack", url: null },
};

/** Defaults of the other inputs: assumptions, labelled so on the screen. Q145 (d). */
export const PLAN_DEFAULTS = {
  notional: "10000",
  hours: "168",
  slippageBps: "2",
  leverage: "3",
} as const;

export const MAX_NOTIONAL_USDC = 100_000_000n;
export const MAX_HOURS = 8760n;
const MAX_BPS = 100n * BPS_SCALE;
const MAX_LEVERAGE = 50n * X_SCALE;

/** The planner's fields; A and B are the pair's two venues, in the pair's order. */
export interface PlanText {
  notional: string;
  hours: string;
  feeA: string;
  feeB: string;
  slippage: string;
  levA: string;
  levB: string;
}

export const defaultPlanText = (
  a: LegVenue = "phoenix",
  b: LegVenue = "hyperliquid",
): PlanText => ({
  notional: PLAN_DEFAULTS.notional,
  hours: PLAN_DEFAULTS.hours,
  feeA: FEE_DEFAULTS[a].bps,
  feeB: FEE_DEFAULTS[b].bps,
  slippage: PLAN_DEFAULTS.slippageBps,
  levA: PLAN_DEFAULTS.leverage,
  levB: PLAN_DEFAULTS.leverage,
});

export interface PlanValues {
  notional: bigint;
  hours: bigint;
  feeBps: { a: bigint; b: bigint };
  slippageBps: bigint;
  leverage: { a: bigint; b: bigint };
}

export type Parsed =
  { ok: true; value: PlanValues } | { ok: false; errors: Partial<Record<keyof PlanText, string>> };

/** A decimal with at most 4 places, scaled by 1e4, within [min, max]; else null. */
function scaled4(s: string, min: bigint, max: bigint): bigint | null {
  const t = s.trim();
  if (!/^\d+(\.\d{1,4})?$/.test(t)) return null;
  const v = decimalToScaled(t, 4);
  return v >= min && v <= max ? v : null;
}

export function parsePlan(t: PlanText): Parsed {
  const errors: Partial<Record<keyof PlanText, string>> = {};
  const notional = parseUsdc(t.notional.trim());
  if (notional === null || notional <= 0n || notional > MAX_NOTIONAL_USDC * ATOMS_PER_USDC) {
    errors.notional = "A USDC amount above 0, up to 100,000,000.";
  }
  const hours = /^\d{1,4}$/.test(t.hours.trim()) ? BigInt(t.hours.trim()) : null;
  if (hours === null || hours < 1n || hours > MAX_HOURS) {
    errors.hours = "Whole hours from 1 to 8,760.";
  }
  const bps = (k: keyof PlanText) => {
    const v = scaled4(t[k], 0n, MAX_BPS);
    if (v === null) errors[k] = "Basis points from 0 to 100, up to 4 decimals.";
    return v;
  };
  const lev = (k: keyof PlanText) => {
    const v = scaled4(t[k], X_SCALE, MAX_LEVERAGE);
    if (v === null) errors[k] = "Leverage from 1× to 50×.";
    return v;
  };
  const fp = bps("feeA");
  const fh = bps("feeB");
  const sl = bps("slippage");
  const lp = lev("levA");
  const lh = lev("levB");
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      notional: notional!,
      hours: hours!,
      feeBps: { a: fp!, b: fh! },
      slippageBps: sl!,
      leverage: { a: lp!, b: lh! },
    },
  };
}

export interface Plan {
  /** The spread the plan is computed at, WAD per hour, and its hour. */
  d: bigint;
  direction: Direction | null;
  /** Indicative: N × |d| per hour, and over H hours, floored. */
  grossPerHour: bigint;
  gross: bigint;
  net: NetResult;
  /** Hours of carry at this spread that pay the costs; null when d = 0. */
  breakEven: bigint | null;
}

/**
 * §9.2 with the floating carry as the gross: spread fees 0 and no swap margin, because no spread
 * market exists to charge or hold them. Never called a locked or fixed return.
 */
export function plan(d: bigint, v: PlanValues): Plan {
  const gross = floatingCarry(v.notional, d, v.hours);
  const net = netModel({
    notional: v.notional,
    hours: v.hours,
    gross,
    feeBps: v.feeBps,
    slippageBps: v.slippageBps,
    spreadFees: 0n,
    otherCosts: 0n,
    leverage: v.leverage,
    extraCapital: 0n,
  });
  return {
    d,
    direction: direction(d),
    grossPerHour: floatingCarry(v.notional, d, 1n),
    gross,
    net,
    breakEven: breakEvenHours(v.notional, d, net.costs),
  };
}
