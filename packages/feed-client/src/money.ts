/**
 * USDC amounts as text. Amounts are `bigint` atoms (10⁻⁶ USDC) end to end; nothing here goes
 * through a float (engineering-rules §4).
 */

export const ATOMS_PER_USDC = 1_000_000n;
const USDC_INPUT = /^\d{1,12}(?:\.\d{0,6})?$/;

/**
 * A decimal USDC string typed by a user ("250", "1,000.5") as atoms, or `null` when it is not a
 * plain non-negative decimal with at most 6 decimals. Commas and spaces are ignored.
 */
export function parseUsdc(input: string): bigint | null {
  const s = input.replace(/[,\s]/g, "");
  if (!USDC_INPUT.test(s)) return null;
  const [whole = "0", frac = ""] = s.split(".");
  return BigInt(whole) * ATOMS_PER_USDC + BigInt(frac.padEnd(6, "0"));
}

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * `atoms` as USDC with `dp` decimals (0 to 6), rounded half away from zero, with thousands
 * separators. A negative amount carries a true minus sign; `signed` adds "+" to a positive one.
 */
export function usdc(atoms: bigint, dp = 2, signed = false): string {
  if (!Number.isInteger(dp) || dp < 0 || dp > 6) throw new RangeError(`dp ${dp}`);
  const neg = atoms < 0n;
  const step = 10n ** BigInt(6 - dp);
  const abs = neg ? -atoms : atoms;
  let units = abs / step;
  if ((abs % step) * 2n >= step) units += 1n;
  const s = units.toString().padStart(dp + 1, "0");
  const body = dp === 0 ? group(s) : `${group(s.slice(0, -dp))}.${s.slice(-dp)}`;
  if (units === 0n) return body;
  if (neg) return `−${body}`;
  return signed ? `+${body}` : body;
}

/** Whole USDC, rounded down: the Hedge screen's proposed notional (06 §6.6). */
export const floorToUsdc = (atoms: bigint): bigint =>
  atoms < 0n ? 0n : (atoms / ATOMS_PER_USDC) * ATOMS_PER_USDC;
