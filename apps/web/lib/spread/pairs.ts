/**
 * Venue pairs from CoinGecko's legs (06 §6.5 "Spread and arbitrage"; Q145 (h)): the signed spread
 * A − B, per hour, the direction (short the higher-rate venue, long the lower) and the flags a
 * reader needs: a leg whose interval is only assumed, a pair that mixes an hour in progress with a
 * settled print, a pair whose venues pay on different intervals. Pure; client modules import it.
 */

import type { CgLeg, LegVenue } from "./cg";
import { abs, simpleApr } from "./math";

export interface Pair {
  a: CgLeg;
  b: CgLeg;
  /** A − B, WAD per hour. Its order is the one given, never flipped. */
  spread: bigint;
  annual: bigint;
  /** The higher-rate venue (short it) and the lower (long it); null at a zero spread. */
  short: CgLeg | null;
  long: CgLeg | null;
  /** One leg is an interval in progress, the other a settled print. */
  mixedKinds: boolean;
  /** The venues pay on different intervals (per hour is then a normalisation, not one period). */
  intervalsDiffer: boolean;
  /** Both intervals are verified (read or from the committed table), not assumed. */
  comparable: boolean;
}

export function pairOf(a: CgLeg, b: CgLeg): Pair {
  const spread = BigInt(a.perHourWad) - BigInt(b.perHourWad);
  return {
    a,
    b,
    spread,
    annual: simpleApr(spread),
    short: spread > 0n ? a : spread < 0n ? b : null,
    long: spread > 0n ? b : spread < 0n ? a : null,
    mixedKinds: a.rateKind !== b.rateKind,
    intervalsDiffer: a.interval.minutes !== b.interval.minutes,
    comparable: a.interval.verified && b.interval.verified,
  };
}

/** The legs' fixed order: Phoenix first, then the venues as listed. Used to orient every pair. */
const ORDER: readonly LegVenue[] = [
  "phoenix",
  "binance",
  "bybit",
  "okx",
  "hyperliquid",
  "pacifica",
  "backpack",
];
const rank = (v: LegVenue) => ORDER.indexOf(v);

/**
 * Every pair of distinct legs, each oriented A before B in the fixed order, ranked by |A − B|
 * (largest first; ties by the venues' order). Pairs with an assumed interval are left out: their
 * per-hour rate rests on a guess.
 */
export function screen(legs: readonly CgLeg[]): Pair[] {
  const sorted = [...legs].sort((x, y) => rank(x.venue) - rank(y.venue));
  const out: Pair[] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const p = pairOf(sorted[i]!, sorted[j]!);
      if (p.comparable) out.push(p);
    }
  }
  return out.sort((x, y) => {
    const dx = abs(x.spread);
    const dy = abs(y.spread);
    if (dx !== dy) return dx > dy ? -1 : 1;
    return rank(x.a.venue) - rank(y.a.venue) || rank(x.b.venue) - rank(y.b.venue);
  });
}

/** A pair's key for a URL: "phoenix-hyperliquid". */
export const pairKey = (a: LegVenue, b: LegVenue) => `${a}-${b}`;

export function parsePairKey(s: string | undefined): [LegVenue, LegVenue] | null {
  if (!s) return null;
  const [a, b, ...rest] = s.split("-");
  if (rest.length > 0 || !a || !b || a === b) return null;
  const ok = (v: string): v is LegVenue => (ORDER as readonly string[]).includes(v);
  return ok(a) && ok(b) ? [a, b] : null;
}

/** Phoenix's rate minus the other leg's, when one leg is Phoenix: the side "Lock the Phoenix leg" takes. */
export function phoenixGap(p: Pair): { d: bigint; other: CgLeg } | null {
  if (p.a.venue === "phoenix") return { d: p.spread, other: p.b };
  if (p.b.venue === "phoenix") return { d: -p.spread, other: p.a };
  return null;
}
