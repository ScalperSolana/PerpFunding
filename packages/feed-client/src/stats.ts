/**
 * Summaries of real Phoenix prints for display: windowed means, missing hours and the JSON
 * snapshot of one market. Integer arithmetic only (engineering-rules §4); the one division is
 * named (`divTrunc`, toward zero, ADR-0003 naming).
 */

import { divTrunc } from "@funding/quant/fixed";
import { printToJson } from "./phoenix.ts";
import { RECENT_PRINTS, type MarketFundingOk, type MeanJson, type Print } from "./types.ts";

export const HOUR_S = 3600;

/** Hours in each mean window. */
export const WINDOW_HOURS = { h24: 24, d7: 168, d30: 720 } as const;

/** The boundary at or before `t` (unix seconds). */
export const boundaryAt = (t: number): number => Math.floor(t / HOUR_S) * HOUR_S;
/** The first boundary strictly after `t`. */
export const nextBoundary = (t: number): number => boundaryAt(t) + HOUR_S;

/**
 * Mean rate per hour of the prints whose boundary lies in the `hours` hours ending at
 * `endBoundary` (inclusive). Missing hours are not filled: the mean is over the prints that exist,
 * and `count` says how many that is.
 */
export function meanOver(prints: readonly Print[], endBoundary: number, hours: number): MeanJson {
  const from = endBoundary - hours * HOUR_S;
  let sum = 0n;
  let count = 0;
  for (const p of prints) {
    if (p.boundary > from && p.boundary <= endBoundary) {
      sum += p.wad;
      count++;
    }
  }
  return { wad: count === 0 ? null : divTrunc(sum, BigInt(count)).toString(), count, hours };
}

/** Boundaries strictly between the first and last print that have no print. */
export function missingHours(prints: readonly Print[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < prints.length; i++) {
    const a = prints[i - 1]!.boundary;
    const b = prints[i]!.boundary;
    for (let h = a + HOUR_S; h < b; h += HOUR_S) out.push(h);
  }
  return out;
}

/** One market's snapshot from validated prints (oldest first). Throws when there are none. */
export function summarize(
  symbol: string,
  prints: readonly Print[],
  fetchedAt: number,
): MarketFundingOk {
  const last = prints.at(-1);
  if (last === undefined) throw new Error(`${symbol}: Phoenix returned no prints`);
  return {
    symbol,
    ok: true,
    last: printToJson(last),
    means: {
      h24: meanOver(prints, last.boundary, WINDOW_HOURS.h24),
      d7: meanOver(prints, last.boundary, WINDOW_HOURS.d7),
      d30: meanOver(prints, last.boundary, WINDOW_HOURS.d30),
    },
    recent: prints.slice(-RECENT_PRINTS).map(printToJson),
    missing: missingHours(prints),
    fetchedAt,
  };
}
