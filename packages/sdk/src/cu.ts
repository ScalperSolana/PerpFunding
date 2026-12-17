/**
 * Compute-unit limits (09 §9.5, 06 §6.5 "Compute"). Founder decision on Q95 (a): the limits come
 * from the C1 devnet measurement plus 30%; until then they are provisional, the larger of 09
 * §9.5's target and the LiteSVM worst case plus 30% (review finding R7-02). Instructions that
 * sync add 1,500 CU per pending print beyond the first (06 §6.2 item 6; at n = 48 `sync_market`
 * gets 90,500, Q79 (b)), and an instruction that creates an account adds 1,950 CU per bump below
 * 255 of it. Same table and rules as `funding_client::cu` (`limit_for`); the golden vectors pin
 * both.
 */

import { getProgramDerivedAddress, type Address, type Instruction } from "@solana/kit";

import { addressBytes, concat, writeLE } from "./bytes.ts";
import { COMPUTE_BUDGET_PROGRAM, TAG } from "./constants.ts";

/** The limit for the admin instructions (tags 0 to 12), the CLI's (09 §9.5). */
export const CU_ADMIN = 200_000;

/** 09 §9.5's requested limit per instruction tag, every tag of 09 §9.2. */
export const CU_LIMITS: Readonly<Record<number, number>> = Object.freeze({
  [TAG.initConfig]: CU_ADMIN,
  [TAG.queueConfigChange]: CU_ADMIN,
  [TAG.executeConfigChange]: CU_ADMIN,
  [TAG.cancelConfigChange]: CU_ADMIN,
  [TAG.setGlobalFlags]: CU_ADMIN,
  [TAG.createMarket]: CU_ADMIN,
  [TAG.goLive]: CU_ADMIN,
  [TAG.setMarketFlags]: CU_ADMIN,
  [TAG.queueParams]: CU_ADMIN,
  [TAG.executeParams]: CU_ADMIN,
  [TAG.cancelParams]: CU_ADMIN,
  [TAG.setPermit]: CU_ADMIN,
  [TAG.sweepProtocolFees]: CU_ADMIN,
  [TAG.syncMarket]: 20_000,
  [TAG.freezeMarket]: 20_000,
  [TAG.depositLiquidity]: 150_000,
  // Provisional (Q95 (a)): the LiteSVM worst case plus 30% is above 09 §9.5's 150,000 for these.
  [TAG.withdrawLiquidity]: 216_000,
  [TAG.openPosition]: 200_000,
  [TAG.addMargin]: 80_000,
  [TAG.removeMargin]: 80_000,
  [TAG.closePosition]: 180_000,
  [TAG.liquidatePosition]: 100_000,
  [TAG.settlePosition]: 80_000,
  [TAG.claimPosition]: 80_000,
});

/** CU per pending print beyond the first, for instructions that sync (09 §9.5). */
export const CU_PER_EXTRA_PRINT = 1_500;

/** The instructions of `CU_LIMITS` that take SRC and so sync first (09 §9.2). */
const SYNCS = new Set<number>([
  TAG.syncMarket,
  TAG.freezeMarket,
  TAG.depositLiquidity,
  TAG.withdrawLiquidity,
  TAG.openPosition,
  TAG.addMargin,
  TAG.removeMargin,
  TAG.closePosition,
  TAG.liquidatePosition,
  TAG.settlePosition,
]);

/** CU per bump below 255 of the account an instruction creates: 1,500 per extra
 * `find_program_address` attempt (09 §9.5), plus 30%. */
export const CU_PER_BUMP_BELOW_255 = 1_950;

/** The instructions that create a PDA found with `find_program_address`: the LP account and
 * the position. */
const CREATES = new Set<number>([TAG.depositLiquidity, TAG.openPosition]);

/**
 * The CU limit to request for instruction `tag` while `pending` prints are pending: the table's
 * limit, plus 1,500 per pending print beyond the first for an instruction that syncs, plus 1,950
 * per bump below 255 of the account it creates (`bump`, for a deposit or an open).
 */
export function cuLimit(tag: number, pending = 0, bump?: number): number {
  const base = CU_LIMITS[tag];
  if (base === undefined) throw new RangeError(`no CU limit for instruction tag ${tag} (09 §9.5)`);
  if (!Number.isInteger(pending) || pending < 0) throw new RangeError(`pending: ${pending}`);
  if (bump !== undefined && (!Number.isInteger(bump) || bump < 0 || bump > 255)) {
    throw new RangeError(`bump: ${bump}`);
  }
  const prints = SYNCS.has(tag) ? CU_PER_EXTRA_PRINT * Math.max(0, pending - 1) : 0;
  const bumps = bump !== undefined && CREATES.has(tag) ? CU_PER_BUMP_BELOW_255 * (255 - bump) : 0;
  return base + prints + bumps;
}

/**
 * The limit to request for `ix` at `pending`, as `funding_client::cu::limit_for`: the bump of the
 * account it would create is derived from the instruction itself (`deposit_liquidity`: the LP
 * account of the owner at account 0 and the market at 2; `open_position`: the position of the
 * same with the nonce, the last 8 data bytes), counted whether or not the account exists yet.
 * Another program's instruction, or one with no data, gets the admin limit.
 */
export async function cuLimitFor(
  ix: Instruction,
  pending: number,
  programId: Address,
): Promise<number> {
  const data = ix.data;
  const tag = data?.[0];
  if (ix.programAddress !== programId || data === undefined || tag === undefined) return CU_ADMIN;
  if (CU_LIMITS[tag] === undefined) return CU_ADMIN;
  const owner = ix.accounts?.[0]?.address;
  const market = ix.accounts?.[2]?.address;
  let seeds: Uint8Array[] | null = null;
  const text = (s: string) => new TextEncoder().encode(s);
  if (owner !== undefined && market !== undefined) {
    if (tag === TAG.depositLiquidity) {
      seeds = [text("lp"), addressBytes(market), addressBytes(owner)];
    } else if (tag === TAG.openPosition && data.length >= 9) {
      const nonce = data.slice(data.length - 8);
      seeds = [text("position"), addressBytes(market), addressBytes(owner), nonce];
    }
  }
  if (seeds === null) return cuLimit(tag, pending);
  const [, bump] = await getProgramDerivedAddress({ programAddress: programId, seeds });
  return cuLimit(tag, pending, bump);
}

/**
 * The compute-budget instructions: `SetComputeUnitLimit(limit)`, then
 * `SetComputeUnitPrice(microLamports)` only when a price is given. On testnet the app gives no
 * price and leaves the priority fee to the wallet (Q69).
 */
export function computeBudget(limit: number, microLamports?: bigint): Instruction[] {
  if (!Number.isInteger(limit) || limit <= 0 || limit > 1_400_000) {
    throw new RangeError(`CU limit: ${limit}`);
  }
  const out: Instruction[] = [
    {
      programAddress: COMPUTE_BUDGET_PROGRAM,
      data: concat(Uint8Array.of(2), writeLE(BigInt(limit), 4, false)),
    },
  ];
  if (microLamports !== undefined) {
    out.push({
      programAddress: COMPUTE_BUDGET_PROGRAM,
      data: concat(Uint8Array.of(3), writeLE(microLamports, 8, false)),
    });
  }
  return out;
}
