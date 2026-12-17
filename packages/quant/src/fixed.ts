/**
 * Fixed-point helpers of ADR-0003: WAD scale, the three division functions and range checks.
 * Every value is a bigint. Intermediates are checked against the i128 range the program uses,
 * so an expression that would overflow on-chain throws `MathOverflow` here too.
 */

import { fail } from "./errors.ts";

export const WAD = 10n ** 18n;
export const I128_MAX = 2n ** 127n - 1n;
export const I128_MIN = -(2n ** 127n);
export const U64_MAX = 2n ** 64n - 1n;

/** Throws `MathOverflow` unless `x` fits in i128. Returns `x`. */
export function i128(x: bigint): bigint {
  if (x > I128_MAX || x < I128_MIN) fail("MathOverflow", "i128 range");
  return x;
}

/** Throws `MathOverflow` unless `0 ≤ x ≤ u64::MAX`. Returns `x`. */
export function u64(x: bigint): bigint {
  if (x < 0n || x > U64_MAX) fail("MathOverflow", "u64 range");
  return x;
}

/** Checked i128 product. */
export function mul(a: bigint, b: bigint): bigint {
  return i128(i128(a) * i128(b));
}

function checkDivisor(b: bigint): void {
  if (b <= 0n) fail("MathOverflow", "divisor must be positive (ADR-0003)");
}

/** Rounds toward zero (Rust's `/`). ADR-0003. */
export function divTrunc(a: bigint, b: bigint): bigint {
  checkDivisor(b);
  return i128(i128(a) / b);
}

/** Rounds toward −∞. ADR-0003. */
export function divFloor(a: bigint, b: bigint): bigint {
  checkDivisor(b);
  i128(a);
  const q = a / b;
  return a % b !== 0n && a < 0n ? q - 1n : q;
}

/** Rounds toward +∞. ADR-0003. */
export function divCeil(a: bigint, b: bigint): bigint {
  checkDivisor(b);
  i128(a);
  const q = a / b;
  return a % b !== 0n && a > 0n ? q + 1n : q;
}

export function clamp(x: bigint, lo: bigint, hi: bigint): bigint {
  return x < lo ? lo : x > hi ? hi : x;
}

export const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);
export const max = (a: bigint, b: bigint): bigint => (a > b ? a : b);
export const abs = (a: bigint): bigint => (a < 0n ? -a : a);
