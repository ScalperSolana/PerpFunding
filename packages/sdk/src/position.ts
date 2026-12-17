/**
 * A position's values (03 §3.3, §3.8, 06 §6.5 "Positions"), computed by the program's own code
 * in `crates/funding-math-wasm` on the `Market` and `Position` accounts' bytes. `pnl_final`
 * counts applied prints only (03 §3.3), so these do not depend on the clock.
 */

import { fundingMath } from "./math.ts";
import type { FundingWasm, PositionValue } from "./wasm.ts";

/** Every value below at once: `pnl_final`, `equity`, `mm`, `equity − mm`, worst-case prints. */
export function positionValue(
  market: Uint8Array,
  position: Uint8Array,
  math: FundingWasm = fundingMath(),
): PositionValue {
  return math.positionValue(market, position);
}

/** `pnl_final` at the series' eval point (03 §3.3): the program's `series::pnl_final`. */
export function pnlFinal(
  market: Uint8Array,
  position: Uint8Array,
  math: FundingWasm = fundingMath(),
): bigint {
  return math.positionValue(market, position).pnlFinal;
}

/** `equity = margin + pnl_final` (03 §3.8). */
export function equity(
  market: Uint8Array,
  position: Uint8Array,
  math: FundingWasm = fundingMath(),
): bigint {
  return math.positionValue(market, position).equity;
}

/** How far a position is from liquidation (06 §6.5 "Positions"). */
export interface LiquidationDistance {
  /** `equity − mm`, atoms; negative when the position is liquidatable now. */
  usdc: bigint;
  /**
   * The fewest further prints at the adverse cap after which `equity < mm` (each moves the PnL
   * by `−N × (cap + s × f) / WAD`, the adverse mark of 03 §3.7); `0n` when liquidatable now;
   * null when none of the series' remaining prints can bring it there.
   */
  prints: bigint | null;
}

/** `equity − mm` and the worst-case prints to liquidation (06 §6.5 "Positions"). */
export function distanceToLiquidation(
  market: Uint8Array,
  position: Uint8Array,
  math: FundingWasm = fundingMath(),
): LiquidationDistance {
  const v = math.positionValue(market, position);
  return { usdc: v.room, prints: v.worstCasePrints };
}
