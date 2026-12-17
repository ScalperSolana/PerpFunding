/**
 * The program's errors (09 §9.3), with their stable codes. Same table as
 * `programs/funding/src/error.rs` and `funding_client::errors` (the golden vectors pin it).
 */

export const ERRORS = {
  0: "InvalidInstruction",
  1: "InvalidAccount",
  2: "Unauthorized",
  3: "MathOverflow",
  4: "InvalidParams",
  5: "TimelockNotReady",
  6: "NothingPending",
  7: "MarketNotLive",
  8: "MarketFrozen",
  9: "Paused",
  10: "Insolvent",
  11: "FeedNotFresh",
  12: "EpochMismatch",
  13: "PendingPrints",
  14: "InvalidExpiry",
  15: "SeriesCapacity",
  16: "NotionalOutOfRange",
  17: "OpenInterestCap",
  18: "QuoteOutOfBounds",
  19: "SlippageExceeded",
  20: "InsufficientMargin",
  21: "PoolCover",
  22: "InsufficientCash",
  23: "PoolBelowMinimum",
  24: "PoolImpaired",
  25: "DepositLocked",
  26: "PositionHealthy",
  27: "PositionNotOpen",
  28: "UseSettle",
  29: "NotSettleable",
  30: "NothingToClaim",
  31: "NotFreezable",
  32: "WarmupIncomplete",
  33: "PermitRequired",
  34: "InvalidState",
  35: "InvalidAmount",
  40: "SourceAccount",
  41: "SourceLayout",
  42: "SourceIdentity",
  43: "SourceConfig",
  44: "SourceTime",
  45: "SourceGap",
  46: "MarkStale",
  47: "MarkJump",
  48: "SourceBounds",
  49: "AboveHardCeiling",
  50: "SyncPaused",
} as const satisfies Record<number, string>;

export type ErrorCode = keyof typeof ERRORS;
export type ErrorName = (typeof ERRORS)[ErrorCode];

/** The name of a program error code, or null for a code 09 §9.3 does not define. */
export function errorName(code: number): ErrorName | null {
  return Object.hasOwn(ERRORS, code) ? ERRORS[code as ErrorCode] : null;
}

/** The code of an error name. */
export function errorCode(name: ErrorName): ErrorCode {
  for (const [k, v] of Object.entries(ERRORS)) if (v === name) return Number(k) as ErrorCode;
  throw new RangeError(`unknown error ${name}`);
}

/** Codes 40 to 50: a skipped sync (04 §4.3, §4.5). */
export function isSyncSkip(code: number): boolean {
  return code >= 40 && code <= 50;
}

/**
 * The program's custom error code in a transaction error as JSON-RPC returns it
 * (`{"InstructionError":[i,{"Custom":n}]}`), or null. `@solana/kit`'s RPC client returns the
 * code (and the index) as a `bigint`; both forms are read.
 */
export function customCode(err: unknown): number | null {
  if (typeof err !== "object" || err === null) return null;
  const ie = (err as { InstructionError?: unknown }).InstructionError;
  if (!Array.isArray(ie) || ie.length !== 2) return null;
  const inner = ie[1] as { Custom?: unknown } | null;
  if (typeof inner !== "object" || inner === null) return null;
  if (typeof inner.Custom === "number") return inner.Custom;
  if (typeof inner.Custom === "bigint" && inner.Custom >= 0n && inner.Custom <= 0xffffffffn) {
    return Number(inner.Custom);
  }
  return null;
}
