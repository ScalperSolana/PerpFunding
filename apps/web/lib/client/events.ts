/**
 * Fired after any transaction from this page settles (landed, failed, expired or unknown), so
 * every list of the wallet's positions, shares and balances re-reads instead of showing the
 * state before it (review M2).
 */
export const POSITIONS_CHANGED = "perpfunding:positions-changed";

export const positionsChanged = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(POSITIONS_CHANGED));
};
