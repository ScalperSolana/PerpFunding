import { ERRORS, customCode, errorName, isSyncSkip } from "@funding/sdk";

/**
 * One sentence per program error of 09 §9.3 a user can meet, and what the app does next
 * (plan/P6-live.md §6). `{x}` placeholders are filled from the context the caller passes.
 */
export type Next = "requote" | "reread" | "settle" | "hold" | "none";

export interface Explained {
  name: string;
  text: string;
  next: Next;
}

const USER: Record<string, { text: string; next: Next }> = {
  MarketNotLive: { text: "This market opens after warm-up.", next: "none" },
  MarketFrozen: {
    text: "This market is frozen. Positions can be settled and claimed.",
    next: "settle",
  },
  Paused: { text: "This is paused on this market for now.", next: "none" },
  Insolvent: {
    text: "The pool cannot pay in full now. Payouts depend on the pool's cash; unpaid gains are paid as cash comes in.",
    next: "none",
  },
  FeedNotFresh: {
    text: "This hour's rate has not landed yet. Try again in a few seconds.",
    next: "reread",
  },
  EpochMismatch: {
    text: "A new hourly rate landed while you were signing. Check the new quote.",
    next: "requote",
  },
  PendingPrints: {
    text: "More rates are pending than you accepted. Review the worst-case value.",
    next: "hold",
  },
  InvalidExpiry: { text: "That expiry is no longer available.", next: "requote" },
  SeriesCapacity: {
    text: "No room for a new expiry on this market. Pick an expiry that already has positions.",
    next: "none",
  },
  NotionalOutOfRange: { text: "That size is outside this market's limits.", next: "none" },
  OpenInterestCap: {
    text: "The market is full at that size. Try a smaller notional.",
    next: "requote",
  },
  QuoteOutOfBounds: { text: "The pool cannot quote this trade right now.", next: "none" },
  SlippageExceeded: {
    text: "The price moved beyond your tolerance. Check the new quote.",
    next: "requote",
  },
  InsufficientMargin: { text: "Margin is below what this position needs.", next: "none" },
  PoolCover: {
    text: "The pool does not have enough cover for this now: it needs the money for open positions.",
    next: "none",
  },
  InsufficientCash: { text: "The pool does not have enough cash for this now.", next: "none" },
  PoolBelowMinimum: { text: "The pool is below the size needed to open positions.", next: "none" },
  PoolImpaired: { text: "Deposits are closed while the pool is impaired.", next: "none" },
  DepositLocked: { text: "Your pool shares are still locked.", next: "none" },
  PositionNotOpen: { text: "This position is no longer open.", next: "reread" },
  UseSettle: { text: "This expiry has ended. Settle the position instead.", next: "settle" },
  NotSettleable: { text: "This position can be settled after its expiry.", next: "none" },
  NothingToClaim: { text: "Nothing to claim yet.", next: "reread" },
  PermitRequired: { text: "This market is invite-only.", next: "none" },
  InvalidAmount: {
    text: "Enter an amount above the minimum and within your balance.",
    next: "none",
  },
};

/** The user-facing explanation of program error `code`. */
export function explainCode(code: number): Explained {
  const name = errorName(code);
  if (name === null)
    return {
      name: `Custom(${code})`,
      text: `The transaction was rejected (error ${code}). Nothing was sent.`,
      next: "none",
    };
  if (isSyncSkip(code)) {
    return {
      name,
      text: `The rate feed failed a check (${name}). New positions and deposits wait until it passes.`,
      next: "none",
    };
  }
  const u = USER[name];
  if (u) return { name, ...u };
  return { name, text: `The transaction was rejected (${name}). Nothing was sent.`, next: "none" };
}

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

/**
 * The innermost program that failed, from a transaction's logs: the first
 * `Program <id> failed: …` line (a failing CPI logs its own line before its caller's).
 */
export function failingProgram(logs: readonly string[]): string | null {
  for (const l of logs) {
    const m = /^Program (\w+) failed: /.exec(l);
    if (m) return m[1]!;
  }
  return null;
}

/**
 * Explains a failed instruction. A `Custom(n)` is the funding program's error only when the
 * funding program is the one that failed: a Token or System error reached through a CPI
 * carries the funding instruction's index but its own code (Token's 1 is insufficient funds,
 * which is also the funding program's code 1). The logs name the failing program; without them
 * the failing instruction's program (`programs[index]`) is used.
 */
export function explainFailure(
  programId: string,
  err: unknown,
  logs: readonly string[],
  programs: readonly string[] = [],
): Explained | null {
  const code = customCode(err);
  if (code === null) return null;
  // The index is a number in JSON and a bigint from @solana/kit.
  const ie = (err as { InstructionError?: [number | bigint, unknown] }).InstructionError;
  const failed = failingProgram(logs) ?? (ie ? programs[Number(ie[0])] : undefined) ?? null;
  if (failed === null || failed === programId) return explainCode(code);
  if (failed === TOKEN_PROGRAM && code === 1) {
    return {
      name: "Token:InsufficientFunds",
      text: "Not enough USDC in your wallet. On the test network, use the faucet.",
      next: "none",
    };
  }
  if (failed === SYSTEM_PROGRAM && code === 1) {
    return {
      name: "System:InsufficientFunds",
      text: "Not enough SOL for this transaction. On the test network, use the faucet.",
      next: "none",
    };
  }
  const label =
    failed === TOKEN_PROGRAM
      ? "Token"
      : failed === SYSTEM_PROGRAM
        ? "System"
        : failed === ATA_PROGRAM
          ? "Associated Token"
          : failed;
  return {
    name: `${label}:${code}`,
    text: `The ${label} program rejected the transaction (error ${code}). Nothing was sent.`,
    next: "none",
  };
}

/** Every code of 09 §9.3 (for the coverage test). */
export const ALL_CODES = Object.keys(ERRORS).map(Number);
export const USER_NAMES = Object.keys(USER);
