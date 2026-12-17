/**
 * The expiries a position could be opened in, from the clock (ADR-0004 §2, 03 §3.6 rule 4).
 *
 * A series is a boundary that is also 00:00 UTC. It is open for trading when
 * `MIN_TENOR_PRINTS ≤ expiry_k − last_k ≤ MAX_TENOR_PRINTS`. Before a market exists there is no
 * `last_k`; the app uses the last boundary the clock has passed, which is the market's `last_k`
 * whenever its feed is fresh (`pending = 0`, 04 §4.2).
 */

import { MAX_TENOR_PRINTS, MIN_TENOR_PRINTS } from "@funding/quant/params";
import { HOUR_S, boundaryAt } from "./stats.ts";

export const DAY_S = 86_400;

export interface Expiry {
  /** The 00:00 UTC boundary of the series' last print, unix seconds. */
  boundary: number;
  /** Prints from the last boundary to the expiry: `expiry_k − last_k`. */
  prints: number;
}

/**
 * Every 00:00 UTC boundary whose distance from `lastBoundary` is 24 to 744 prints, nearest first.
 * `lastBoundary` must be a whole hour. That gives 31 expiries when `lastBoundary` is itself
 * 00:00 UTC and 30 otherwise.
 */
export function validExpiries(lastBoundary: number): Expiry[] {
  if (!Number.isSafeInteger(lastBoundary) || lastBoundary % HOUR_S !== 0) {
    throw new RangeError(`not a boundary: ${lastBoundary}`);
  }
  const lo = lastBoundary + Number(MIN_TENOR_PRINTS) * HOUR_S;
  const hi = lastBoundary + Number(MAX_TENOR_PRINTS) * HOUR_S;
  const out: Expiry[] = [];
  for (let t = Math.ceil(lo / DAY_S) * DAY_S; t <= hi; t += DAY_S) {
    out.push({ boundary: t, prints: (t - lastBoundary) / HOUR_S });
  }
  return out;
}

/** `validExpiries` from a unix time: the last boundary at or before `now`. */
export const expiriesAt = (now: number): Expiry[] => validExpiries(boundaryAt(now));

/** "2026-12-10" for a 00:00 UTC boundary. */
export function isoDate(boundary: number): string {
  return new Date(boundary * 1000).toISOString().slice(0, 10);
}
