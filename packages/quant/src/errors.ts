/** Error names of 09 §9.3. The engine throws `ProtocolError` with exactly these names. */

export const ERROR_CODES = {
  InvalidInstruction: 0,
  InvalidAccount: 1,
  Unauthorized: 2,
  MathOverflow: 3,
  InvalidParams: 4,
  TimelockNotReady: 5,
  NothingPending: 6,
  MarketNotLive: 7,
  MarketFrozen: 8,
  Paused: 9,
  Insolvent: 10,
  FeedNotFresh: 11,
  EpochMismatch: 12,
  PendingPrints: 13,
  InvalidExpiry: 14,
  SeriesCapacity: 15,
  NotionalOutOfRange: 16,
  OpenInterestCap: 17,
  QuoteOutOfBounds: 18,
  SlippageExceeded: 19,
  InsufficientMargin: 20,
  PoolCover: 21,
  InsufficientCash: 22,
  PoolBelowMinimum: 23,
  PoolImpaired: 24,
  DepositLocked: 25,
  PositionHealthy: 26,
  PositionNotOpen: 27,
  UseSettle: 28,
  NotSettleable: 29,
  NothingToClaim: 30,
  NotFreezable: 31,
  WarmupIncomplete: 32,
  PermitRequired: 33,
  InvalidState: 34,
  InvalidAmount: 35,
  SourceAccount: 40,
  SourceLayout: 41,
  SourceIdentity: 42,
  SourceConfig: 43,
  SourceTime: 44,
  SourceGap: 45,
  MarkStale: 46,
  MarkJump: 47,
  SourceBounds: 48,
  AboveHardCeiling: 49,
  SyncPaused: 50,
} as const;

export type ErrorName = keyof typeof ERROR_CODES;

/** Sync skip reasons: the source-related subset of 09 §9.3 (04 §4.3). */
export type SkipReason =
  | "SourceAccount"
  | "SourceLayout"
  | "SourceIdentity"
  | "SourceConfig"
  | "SourceTime"
  | "SourceGap"
  | "MarkStale"
  | "MarkJump"
  | "SourceBounds"
  | "AboveHardCeiling"
  | "SyncPaused"
  | "MathOverflow";

export class ProtocolError extends Error {
  readonly code: ErrorName;
  constructor(code: ErrorName, detail?: string) {
    super(detail === undefined ? code : `${code}: ${detail}`);
    this.code = code;
  }
}

export function fail(code: ErrorName, detail?: string): never {
  throw new ProtocolError(code, detail);
}
