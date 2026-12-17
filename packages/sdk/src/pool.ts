/**
 * The pool's figures and LP quotes (03 §3.4, §3.11, 06 §6.5 "Pool panel"), computed by the
 * program's own code in `crates/funding-math-wasm` on the `Market` account's bytes after vesting
 * at `now`. No sync runs here.
 */

import { decodeMarket } from "./accounts.ts";
import { WAD } from "./constants.ts";
import { fundingMath } from "./math.ts";
import type { DepositQuote, FundingWasm, Valuation, WithdrawQuote } from "./wasm.ts";

import { DEFAULT_AMOUNT_TOLERANCE_BPS } from "./tolerances.ts";

/** The default amount tolerance of 06 §6.5 (tolerances.ts). */
export { DEFAULT_AMOUNT_TOLERANCE_BPS };

/** `LP_NAV`, `cover`, `buffer`, `owed_now`, the haircut and `pending` at `now` (03 §3.4, §3.11). */
export function valuation(
  market: Uint8Array,
  now: bigint,
  math: FundingWasm = fundingMath(),
): Valuation {
  return math.marketValuation(market, now);
}

/**
 * The share price in WAD: `div_floor(LP_NAV × WAD, total_shares)`, the value of one share at
 * `LP_NAV`; `WAD` with no share outstanding (the first deposit's 1:1, 03 §3.11).
 */
export function sharePrice(
  market: Uint8Array,
  now: bigint,
  math: FundingWasm = fundingMath(),
): bigint {
  const total = decodeMarket(market).totalShares;
  if (total === 0n) return WAD;
  return math.divFloor(math.marketValuation(market, now).nav * WAD, total);
}

/** `deposit_liquidity(amount)` at `now`: the shares, `LP_NAV`, and its checks' status. */
export function sharesForDeposit(
  market: Uint8Array,
  config: Uint8Array,
  amount: bigint,
  now: bigint,
  permit?: number,
  math: FundingWasm = fundingMath(),
): DepositQuote {
  return math.depositQuote(market, config, now, amount, permit);
}

/**
 * `withdraw_liquidity(shares)` at `now`, with the exit haircut (03 §3.11): the amount,
 * `nav_exit`, the haircut, `pending`, and its checks' status (the lock and the LP's own share
 * count are the caller's).
 *
 * With prints pending (`pending > 0`) this is a conservative quote: the SDK cannot apply them
 * without the source's prices, so it prices the pending hours with the exit haircut, while a
 * withdrawal whose own sync applies them pays at least as much. Show it as such while prints
 * are pending. With nothing pending it is exact (`client.json`; founder decision 2026-12-10,
 * open question Q96).
 */
export function amountForShares(
  market: Uint8Array,
  shares: bigint,
  now: bigint,
  math: FundingWasm = fundingMath(),
): WithdrawQuote {
  return math.withdrawQuote(market, now, shares);
}

/** `floor(x × (10,000 − bps) / 10,000)` for `x ≥ 0`. */
function less(x: bigint, bps: bigint): bigint {
  if (x < 0n || bps < 0n || bps > 10_000n) throw new RangeError("amount or tolerance out of range");
  return (x * (10_000n - bps)) / 10_000n;
}

/** `min_shares` of 06 §6.5: `floor(expected shares × (10,000 − tolerance bps) / 10,000)`. */
export function minShares(expected: bigint, toleranceBps = DEFAULT_AMOUNT_TOLERANCE_BPS): bigint {
  return less(expected, toleranceBps);
}

/** `min_amount` of 06 §6.5: `floor(expected amount × (10,000 − tolerance bps) / 10,000)`. */
export function minAmount(expected: bigint, toleranceBps = DEFAULT_AMOUNT_TOLERANCE_BPS): bigint {
  return less(expected, toleranceBps);
}
