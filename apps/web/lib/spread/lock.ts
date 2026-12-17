/**
 * "Lock the Phoenix leg" (06 §6.5 "Spread markets"; founder decision 2026-12-13, Q145): until a
 * spread market exists (PF-SPREAD-001 S2–S3), the planner locks only the Phoenix leg of the
 * arbitrage with the existing single-venue Phoenix market, through the Trade ticket, as "Lock the
 * carry" does. Hyperliquid's funding stays floating.
 *
 * Signs, per hour on notional N, positive when received:
 * - d > 0: short Phoenix perp (receives r_P) + Short Floating (pays r_P, receives f): the Phoenix
 *   leg is locked at +f. The long Hyperliquid perp pays r_H: residual −r_H.
 * - d < 0: long Phoenix perp (pays r_P) + Long Floating (receives r_P, pays f): locked at −f. The
 *   short Hyperliquid perp receives r_H: residual +r_H.
 * So with swap side s = −sign(d): locked = −s × f, residual = s × r_H.
 *
 * Pure; client modules may import it.
 */

import { carryFigures, type CarryFigures, type SwapSide } from "@/lib/carry/view";

/** The swap side that locks the Phoenix leg: d > 0 Short Floating, d < 0 Long Floating, 0 none. */
export function phoenixLegSide(d: bigint): SwapSide | null {
  if (d > 0n) return -1;
  if (d < 0n) return 1;
  return null;
}

export interface PhoenixLock {
  side: SwapSide;
  /** The Phoenix leg's locked rate, WAD per hour, signed as received: −side × fixed quote. */
  lockedRate: bigint;
  /** On N to expiry, gross and net of the opening fee (as Fixed carry). */
  figures: CarryFigures;
  /** Hyperliquid's floating funding the perp still receives (+) or pays (−), at its last print. */
  residualRate: bigint;
  /** lockedRate + residualRate: the two together at Hyperliquid's last print. Indicative. */
  combinedRate: bigint;
}

export function phoenixLock(
  side: SwapSide,
  notional: bigint,
  fixedRate: bigint,
  fee: bigint,
  prints: number,
  hyperliquidRate: bigint,
): PhoenixLock {
  const s = BigInt(side);
  const lockedRate = -s * fixedRate;
  const residualRate = s * hyperliquidRate;
  return {
    side,
    lockedRate,
    figures: carryFigures(notional, lockedRate, fee, prints),
    residualRate,
    combinedRate: lockedRate + residualRate,
  };
}
