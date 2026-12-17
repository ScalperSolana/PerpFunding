// Errors (09 §9.3): every code by name, unused codes unnamed, the sync-skip range.

import { describe, expect, it } from "vitest";

import { ERRORS, customCode, errorCode, errorName, isSyncSkip } from "../src/errors.ts";

/** 09 §9.3, copied in order. */
const TABLE = [
  "InvalidInstruction InvalidAccount Unauthorized MathOverflow InvalidParams TimelockNotReady",
  "NothingPending MarketNotLive MarketFrozen Paused Insolvent FeedNotFresh EpochMismatch",
  "PendingPrints InvalidExpiry SeriesCapacity NotionalOutOfRange OpenInterestCap",
  "QuoteOutOfBounds SlippageExceeded InsufficientMargin PoolCover InsufficientCash",
  "PoolBelowMinimum PoolImpaired DepositLocked PositionHealthy PositionNotOpen UseSettle",
  "NotSettleable NothingToClaim NotFreezable WarmupIncomplete PermitRequired InvalidState",
  "InvalidAmount",
]
  .join(" ")
  .split(" ");
const SOURCE = [
  "SourceAccount SourceLayout SourceIdentity SourceConfig SourceTime SourceGap MarkStale",
  "MarkJump SourceBounds AboveHardCeiling SyncPaused",
]
  .join(" ")
  .split(" ");

describe("errors", () => {
  it("names every code of 09 §9.3", () => {
    TABLE.forEach((n, i) => expect(errorName(i)).toBe(n));
    SOURCE.forEach((n, i) => expect(errorName(40 + i)).toBe(n));
    expect(Object.keys(ERRORS)).toHaveLength(TABLE.length + SOURCE.length);
    for (const n of [...TABLE, ...SOURCE]) expect(errorName(errorCode(n as never))).toBe(n);
  });

  it("leaves unused codes unnamed", () => {
    for (const c of [36, 37, 38, 39, 51, -1, 1000]) expect(errorName(c)).toBeNull();
  });

  it("marks codes 40 to 50 as sync skips", () => {
    expect([39, 40, 50, 51].map(isSyncSkip)).toEqual([false, true, true, false]);
  });

  it("reads the custom code of a transaction error", () => {
    expect(customCode({ InstructionError: [0, { Custom: 26 }] })).toBe(26);
    // @solana/kit's RPC client decodes the u32 as a bigint.
    expect(customCode({ InstructionError: [1n, { Custom: 12n }] })).toBe(12);
    expect(customCode({ InstructionError: [1, "InvalidAccountData"] })).toBeNull();
    expect(customCode("AccountNotFound")).toBeNull();
    expect(customCode(null)).toBeNull();
  });
});
