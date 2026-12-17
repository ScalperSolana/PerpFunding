import { usdc } from "@funding/feed-client";

/**
 * A USDC amount (atoms, 6 decimals) shown to `dp` places rounded down, for limits a user may
 * fill in: a Max or "up to" figure must never read above the limit (review L4).
 */
export function usdcFloor(atoms: bigint, dp: number): string {
  const step = 10n ** BigInt(6 - Math.max(0, Math.min(6, dp)));
  const down = atoms >= 0n ? atoms - (atoms % step) : atoms - ((step + (atoms % step)) % step);
  return usdc(down, dp);
}
