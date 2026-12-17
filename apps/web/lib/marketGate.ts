import { marketState, pending, type Market, type MarketStateName } from "@funding/sdk";
import { inviteGate } from "@/lib/permit";

/**
 * The enable matrix of 06 §6.5 "Market states" for one market at `now`: which actions are
 * enabled, held (Close and Withdraw while prints are pending) or disabled with the reason
 * shown, and the banner. Plan/P6-live.md task 9. Pure, for tests.
 */

/** `null`: enabled. `"held"`: wait for the print, then offer the worst case. A string: why not. */
export type Gate = null | "held" | string;

export interface MarketGates {
  state: MarketStateName;
  pending: number;
  banner: string | null;
  open: Gate;
  deposit: Gate;
  withdraw: Gate;
  close: Gate;
  removeMargin: Gate;
  addMargin: Gate;
}

const PAUSED = {
  opens: (scope: readonly string[]) =>
    scope.includes("global")
      ? "New positions are paused on every market."
      : "New positions are paused on this market.",
  deposits: (scope: readonly string[]) =>
    scope.includes("global")
      ? "Deposits are paused on every market."
      : "Deposits are paused on this market.",
};

const LATE = "This hour's rate has not landed yet. It usually does within seconds.";
const SYNC_PAUSED = "Rate updates are paused on this market.";
export const INSOLVENT_BANNER =
  "This market is insolvent: the pool owes more than its cash. Payouts depend on the pool's cash; unpaid gains are paid first as cash comes in, after which the market reopens.";
export const FROZEN_BANNER = "This market is frozen. Positions can be settled and claimed.";
/** 06 §6.5: the hold delay before the worst-case offer. */
export const HOLD_DELAY_S = 60;

/**
 * `permit`: the connected wallet's permit bits on this market, null when it holds none (06 §6.5
 * "invite-only"). Omitted when no permit has been read (no wallet, or a screen that neither opens
 * nor deposits); the rule is then not applied, and a caller that opens or deposits keeps the
 * button off until the read. A state's own reason comes first, as the program checks the permit
 * after the market's state (03 §3.6 check 11, 03 §3.11).
 */
export function marketGates(
  market: Market,
  config: { flags: number },
  now: bigint,
  permit?: number | null,
): MarketGates {
  const g = stateGates(market, config, now);
  if (permit === undefined) return g;
  return {
    ...g,
    open: g.open ?? inviteGate(market, permit, "open"),
    deposit: g.deposit ?? inviteGate(market, permit, "deposit"),
  };
}

function stateGates(market: Market, config: { flags: number }, now: bigint): MarketGates {
  const v = marketState(market, config, now);
  const p = pending(market, now);
  const held: Gate = p > 0 ? "held" : null;
  const opensPaused = v.opensPaused.length > 0 ? PAUSED.opens(v.opensPaused) : null;
  const depositsPaused = v.depositsPaused.length > 0 ? PAUSED.deposits(v.depositsPaused) : null;
  const base = { state: v.state, pending: p };
  switch (v.state) {
    case "Frozen":
      return {
        ...base,
        banner: FROZEN_BANNER,
        open: "This market is frozen.",
        deposit: "This market is frozen.",
        withdraw:
          market.openPositions === 0 ? null : "Withdrawals open once every position is settled.",
        close: "This market is frozen: settle the position instead.",
        removeMargin: "This market is frozen.",
        addMargin: "This market is frozen.",
      };
    case "Insolvent":
      return {
        ...base,
        banner: INSOLVENT_BANNER,
        open: "This market is insolvent.",
        deposit: "This market is insolvent.",
        withdraw: "Withdrawals are closed while the market is insolvent.",
        close: held,
        removeMargin: held === null ? null : LATE,
        addMargin: null,
      };
    case "SyncPaused":
      return {
        ...base,
        banner: null,
        open: SYNC_PAUSED,
        deposit: SYNC_PAUSED,
        withdraw: held,
        close: held,
        removeMargin: SYNC_PAUSED,
        addMargin: null,
      };
    case "Late":
      return {
        ...base,
        banner: null,
        open: LATE,
        deposit: LATE,
        withdraw: "held",
        close: "held",
        removeMargin: LATE,
        addMargin: null,
      };
    case "Warmup":
      return {
        ...base,
        banner: null,
        open: `Opens after warm-up: ${market.lastK} of ${market.params.warmupPrints} prints.`,
        deposit: depositsPaused,
        withdraw: null,
        close: null,
        removeMargin: null,
        addMargin: null,
      };
    case "Fresh":
      return {
        ...base,
        banner: null,
        open: opensPaused,
        deposit: depositsPaused,
        withdraw: null,
        close: null,
        removeMargin: null,
        addMargin: null,
      };
  }
}
