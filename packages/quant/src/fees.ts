/** Fees, margin requirements and fee vesting (03 §3.6, §3.10). */

import { divCeil, divFloor, max, min, mul } from "./fixed.ts";
import { BPS, FEE_VEST_SECS, LP_FEE_SHARE_PCT } from "./params.ts";

/** fee = div_ceil(N × fee_bps, 10_000). 03 §3.10. */
export function fee(n: bigint, feeBps: bigint): bigint {
  return divCeil(mul(n, feeBps), BPS);
}

/** lp_part = div_floor(fee × 80, 100). 03 §3.10. */
export function lpPart(f: bigint): bigint {
  return divFloor(mul(f, LP_FEE_SHARE_PCT), 100n);
}

/** Margin requirement div_ceil(N × bps, 10_000), for `im` and `mm`. 03 §3.6. */
export function requirement(n: bigint, bps: bigint): bigint {
  return divCeil(mul(n, bps), BPS);
}

/** v = div_floor(total × min(max(now − start, 0), FEE_VEST_SECS), FEE_VEST_SECS). 03 §3.10. */
export function vested(total: bigint, start: bigint, now: bigint): bigint {
  const t = min(max(now - start, 0n), FEE_VEST_SECS);
  return divFloor(mul(total, t), FEE_VEST_SECS);
}
