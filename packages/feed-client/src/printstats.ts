/**
 * Plain statistics of real Phoenix prints for the Markets screen: how many were positive, the
 * lowest and the highest, and how many the protocol's per-print cap would have clamped.
 *
 * The cap is the market's `cap` of 03 §3.2 (0.04%/h at the beta default). Sync applies
 * `clamp(raw, −cap, +cap)` to every print (04 §4.4 step 6); a print counts as capped when
 * `|raw| > cap`. Phoenix's API prints stand in for `raw` here: the program computes `raw` from the
 * accumulator and the mark at sync, which differs slightly (04 §4.4).
 */

import type { Print, PrintJson } from "./types.ts";
import { HOUR_S } from "./stats.ts";

export interface PrintStats {
  count: number;
  positive: number;
  negative: number;
  zero: number;
  /** The lowest and highest print; the earliest one on a tie. Null when there are no prints. */
  min: Print | null;
  max: Print | null;
  /** Prints above `+cap` and below `−cap`. */
  cappedHigh: number;
  cappedLow: number;
}

export function printStats(prints: readonly Print[], cap: bigint): PrintStats {
  if (cap <= 0n) throw new RangeError("cap must be positive");
  const s: PrintStats = {
    count: 0,
    positive: 0,
    negative: 0,
    zero: 0,
    min: null,
    max: null,
    cappedHigh: 0,
    cappedLow: 0,
  };
  for (const p of prints) {
    s.count++;
    if (p.wad > 0n) s.positive++;
    else if (p.wad < 0n) s.negative++;
    else s.zero++;
    if (s.min === null || p.wad < s.min.wad) s.min = p;
    if (s.max === null || p.wad > s.max.wad) s.max = p;
    if (p.wad > cap) s.cappedHigh++;
    if (p.wad < -cap) s.cappedLow++;
  }
  return s;
}

/** The prints whose boundary lies in the `hours` hours ending at `endBoundary` (inclusive). */
export function printsInWindow<T extends { boundary: number }>(
  prints: readonly T[],
  endBoundary: number,
  hours: number,
): T[] {
  const from = endBoundary - hours * HOUR_S;
  return prints.filter((p) => p.boundary > from && p.boundary <= endBoundary);
}

/** A print back from its JSON form. Throws on a WAD that is not a decimal integer. */
export function printFromJson(j: PrintJson): Print {
  if (!/^-?\d+$/.test(j.wad)) throw new RangeError(`bad wad ${JSON.stringify(j.wad)}`);
  return { ts: j.ts, boundary: j.boundary, pct: j.pct, wad: BigInt(j.wad), late: j.late };
}
