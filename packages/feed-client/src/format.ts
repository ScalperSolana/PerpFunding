/**
 * Rate formatting. Rates stay `bigint` WAD until they become text; nothing here returns a float.
 *
 * Per hour: percent of notional per hour (06 §6.5). Simple annual: the hourly rate × 8,760, with
 * no compounding, always labelled as such next to the hourly figure.
 */

const PCT_SCALE = 10n ** 16n; // WAD per 1 %
export const HOURS_PER_YEAR = 8760n;

/** `wad` as a percentage with `dp` decimals, rounded half away from zero. No sign for ≥ 0. */
export function pct(wad: bigint, dp: number): string {
  if (!Number.isInteger(dp) || dp < 0 || dp > 16) throw new RangeError(`dp ${dp}`);
  const neg = wad < 0n;
  const q = (neg ? -wad : wad) * 10n ** BigInt(dp);
  let units = q / PCT_SCALE;
  if ((q % PCT_SCALE) * 2n >= PCT_SCALE) units += 1n;
  const s = units.toString().padStart(dp + 1, "0");
  const body = dp === 0 ? s : `${s.slice(0, -dp)}.${s.slice(-dp)}`;
  return neg && units !== 0n ? `-${body}` : body;
}

/** As `pct`, with an explicit "+" for positive values and a true minus sign for negative ones. */
export function signedPct(wad: bigint, dp: number): string {
  const s = pct(wad, dp);
  if (s.startsWith("-")) return `−${s.slice(1)}`;
  return /[1-9]/.test(s) ? `+${s}` : s;
}

/** The simple annual equivalent of an hourly rate: × 8,760, not compounded. */
export const simpleAnnual = (hourlyWad: bigint): bigint => hourlyWad * HOURS_PER_YEAR;

/** -1, 0 or +1. */
export const sign = (wad: bigint): -1 | 0 | 1 => (wad > 0n ? 1 : wad < 0n ? -1 : 0);
