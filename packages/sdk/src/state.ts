/**
 * The app's market state and feed badge, derived from the `Market` and `Config` accounts and the
 * clock (06 §6.5 "Market states", "Feed-status badge").
 */

import { CONFIG_FLAG, MARKET_FLAG } from "./constants.ts";
import { pending, type FeedView } from "./feed.ts";

/** 06 §6.5 "Market states", in the table's order of precedence. */
export type MarketStateName = "Frozen" | "Insolvent" | "SyncPaused" | "Late" | "Warmup" | "Fresh";

/** Who paused an action: the market's own flag, the global one in `Config`, or both. */
export type PauseReason = "market" | "global";

export interface MarketStateView {
  state: MarketStateName;
  /** Why opens are paused (the row "Opens paused" of 06 §6.5); empty when they are not. */
  opensPaused: PauseReason[];
  /** Why deposits are paused (the row "Deposits paused"); empty when they are not. */
  depositsPaused: PauseReason[];
}

/** The fields of a `Market` the state rules read. */
export interface StateMarket extends FeedView {
  flags: number;
}

const reasons = (market: boolean, global: boolean): PauseReason[] => [
  ...(market ? (["market"] as const) : []),
  ...(global ? (["global"] as const) : []),
];

/**
 * The market's state, checked in 06 §6.5's order: Frozen (`status = Frozen`), Insolvent (flag),
 * Sync paused (flag), Late (`pending > 0`), Warm-up (`status = Warmup`), else Fresh. The opens
 * and deposits pauses are reported beside the state, from the market's flags and `Config`'s.
 */
export function marketState(
  market: StateMarket,
  config: { flags: number },
  now: bigint,
): MarketStateView {
  const f = market.flags;
  const state: MarketStateName =
    market.status === "Frozen"
      ? "Frozen"
      : f & MARKET_FLAG.insolvent
        ? "Insolvent"
        : f & MARKET_FLAG.syncPaused
          ? "SyncPaused"
          : pending(market, now) > 0
            ? "Late"
            : market.status === "Warmup"
              ? "Warmup"
              : "Fresh";
  return {
    state,
    opensPaused: reasons(
      (f & MARKET_FLAG.opensPaused) !== 0,
      (config.flags & CONFIG_FLAG.opensPaused) !== 0,
    ),
    depositsPaused: reasons(
      (f & MARKET_FLAG.depositsPaused) !== 0,
      (config.flags & CONFIG_FLAG.depositsPaused) !== 0,
    ),
  };
}

export type FeedBadge = "Live" | "Late" | "Paused" | "Frozen";

/**
 * The feed-status badge (06 §6.5): Frozen; Paused while `sync_paused` is set (the row "Sync
 * paused": badge "Paused"); Late while `pending > 0`; otherwise Live.
 */
export function feedBadge(market: StateMarket, now: bigint): FeedBadge {
  if (market.status === "Frozen") return "Frozen";
  if (market.flags & MARKET_FLAG.syncPaused) return "Paused";
  if (pending(market, now) > 0) return "Late";
  return "Live";
}
