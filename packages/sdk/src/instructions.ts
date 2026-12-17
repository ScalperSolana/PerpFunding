/**
 * Builders for the user and permissionless instructions (09 §9.2, ADR-0007 §1); the admin
 * instructions stay in the CLI. Accounts are exactly those of 09 §9.2, in order, with an
 * optional trailing `[permit]`; data is the tag byte, then the arguments little-endian at fixed
 * width. Same builders as `funding_client::ix` (the golden vectors pin both).
 *
 * The account lists of `liquidate_position`, `settle_position` and `claim_position` are those of
 * spec 0.4.0 (review finding R4-03 and the pay-down of R4-01: each takes the fee vault, and claim
 * the LP vault).
 */

import { AccountRole, type AccountMeta, type Address, type Instruction } from "@solana/kit";

import { lpAddress, positionAddress, vaultAddress, configAddress } from "./address.ts";
import { concat, writeLE } from "./bytes.ts";
import { SYSTEM_PROGRAM, TAG, TOKEN_PROGRAM, VaultKind } from "./constants.ts";
import type { Network } from "./network.ts";

/** The accounts of one market every builder needs. */
export interface MarketAccounts {
  readonly programId: Address;
  readonly config: Address;
  readonly market: Address;
  /** The source account of the network (SRC, first half). */
  readonly sourceAccount: Address;
  /** The Phoenix market account the entry names, `Market.phoenix_market` (SRC, second half). */
  readonly phoenixMarket: Address;
  readonly lpVault: Address;
  readonly feeVault: Address;
  readonly marginVault: Address;
  readonly protocolVault: Address;
}

/** Derives the PDAs of [`MarketAccounts`] for `market` on `network`. */
export async function marketAccounts(
  network: Network,
  market: Address,
  phoenixMarket: Address,
): Promise<MarketAccounts> {
  const p = network.programId;
  const [config, lpVault, feeVault, marginVault, protocolVault] = await Promise.all([
    configAddress(p),
    vaultAddress(p, market, VaultKind.Lp),
    vaultAddress(p, market, VaultKind.FeeVesting),
    vaultAddress(p, market, VaultKind.Margin),
    vaultAddress(p, market, VaultKind.ProtocolFee),
  ]);
  return {
    programId: p,
    config,
    market,
    sourceAccount: network.sourceAccount,
    phoenixMarket,
    lpVault,
    feeVault,
    marginVault,
    protocolVault,
  };
}

const r = (address: Address): AccountMeta => ({ address, role: AccountRole.READONLY });
const w = (address: Address): AccountMeta => ({ address, role: AccountRole.WRITABLE });
const s = (address: Address): AccountMeta => ({ address, role: AccountRole.READONLY_SIGNER });
const sw = (address: Address): AccountMeta => ({ address, role: AccountRole.WRITABLE_SIGNER });

const src = (m: MarketAccounts) => [r(m.sourceAccount), r(m.phoenixMarket)];
const u8 = (v: number) => writeLE(BigInt(v), 1, false);
const u32 = (v: number) => writeLE(BigInt(v), 4, false);
const u64 = (v: bigint) => writeLE(v, 8, false);
const i64 = (v: bigint) => writeLE(v, 8, true);
const i128 = (v: bigint) => writeLE(v, 16, true);

function ix(
  m: MarketAccounts,
  accounts: AccountMeta[],
  tag: number,
  ...args: Uint8Array[]
): Instruction {
  return { programAddress: m.programId, accounts, data: concat(Uint8Array.of(tag), ...args) };
}

/** Tag 13: market (w), SRC. Permissionless; the fee payer signs. */
export function syncMarket(m: MarketAccounts): Instruction {
  return ix(m, [w(m.market), ...src(m)], TAG.syncMarket);
}

/** Tag 14: market (w), SRC. Permissionless; the fee payer signs (03 §3.13). */
export function freezeMarket(m: MarketAccounts): Instruction {
  return ix(m, [w(m.market), ...src(m)], TAG.freezeMarket);
}

/**
 * Tag 15: owner (s,w), config, market (w), SRC, lp_position (w), owner USDC (w), LP vault (w),
 * fee vault (w), TOK, system_program, [permit].
 */
export async function depositLiquidity(
  m: MarketAccounts,
  a: { owner: Address; ownerUsdc: Address; permit?: Address; amount: bigint; minShares: bigint },
): Promise<Instruction> {
  const lp = await lpAddress(m.programId, m.market, a.owner);
  return ix(
    m,
    [
      sw(a.owner),
      r(m.config),
      w(m.market),
      ...src(m),
      w(lp),
      w(a.ownerUsdc),
      w(m.lpVault),
      w(m.feeVault),
      r(TOKEN_PROGRAM),
      r(SYSTEM_PROGRAM),
      ...(a.permit !== undefined ? [r(a.permit)] : []),
    ],
    TAG.depositLiquidity,
    u64(a.amount),
    u64(a.minShares),
  );
}

/**
 * Tag 16: owner (s), market (w), SRC, lp_position (w), owner USDC (w), LP vault (w),
 * fee vault (w), TOK.
 */
export async function withdrawLiquidity(
  m: MarketAccounts,
  a: { owner: Address; ownerUsdc: Address; shares: bigint; minAmount: bigint; maxPending: number },
): Promise<Instruction> {
  const lp = await lpAddress(m.programId, m.market, a.owner);
  return ix(
    m,
    [
      s(a.owner),
      w(m.market),
      ...src(m),
      w(lp),
      w(a.ownerUsdc),
      w(m.lpVault),
      w(m.feeVault),
      r(TOKEN_PROGRAM),
    ],
    TAG.withdrawLiquidity,
    u64(a.shares),
    u64(a.minAmount),
    u8(a.maxPending),
  );
}

/** The arguments of `open_position` in 09 §9.2 order. */
export interface OpenArgs {
  /** +1 Long, −1 Short. */
  side: 1 | -1;
  notional: bigint;
  expiryBoundary: bigint;
  margin: bigint;
  limitRate: bigint;
  maxFee: bigint;
  expectedK: number;
  nonce: bigint;
}

/**
 * Tag 17: owner (s,w), config, market (w), SRC, position (w), owner USDC (w), margin vault (w),
 * fee vault (w), protocol vault (w), LP vault (w), TOK, system_program, [permit].
 */
export async function openPosition(
  m: MarketAccounts,
  a: OpenArgs & { owner: Address; ownerUsdc: Address; permit?: Address },
): Promise<Instruction> {
  const position = await positionAddress(m.programId, m.market, a.owner, a.nonce);
  return ix(
    m,
    [
      sw(a.owner),
      r(m.config),
      w(m.market),
      ...src(m),
      w(position),
      w(a.ownerUsdc),
      w(m.marginVault),
      w(m.feeVault),
      w(m.protocolVault),
      w(m.lpVault),
      r(TOKEN_PROGRAM),
      r(SYSTEM_PROGRAM),
      ...(a.permit !== undefined ? [r(a.permit)] : []),
    ],
    TAG.openPosition,
    writeLE(BigInt(a.side), 1, true),
    u64(a.notional),
    i64(a.expiryBoundary),
    u64(a.margin),
    i128(a.limitRate),
    u64(a.maxFee),
    u32(a.expectedK),
    u64(a.nonce),
  );
}

function changeMargin(
  tag: number,
  m: MarketAccounts,
  a: { owner: Address; position: Address; ownerUsdc: Address; amount: bigint },
): Instruction {
  return ix(
    m,
    [
      s(a.owner),
      w(m.market),
      ...src(m),
      w(a.position),
      w(a.ownerUsdc),
      w(m.marginVault),
      r(TOKEN_PROGRAM),
    ],
    tag,
    u64(a.amount),
  );
}

/** Tag 18: owner (s), market (w), SRC, position (w), owner USDC (w), margin vault (w), TOK. */
export function addMargin(
  m: MarketAccounts,
  a: { owner: Address; position: Address; ownerUsdc: Address; amount: bigint },
): Instruction {
  return changeMargin(TAG.addMargin, m, a);
}

/** Tag 19: as tag 18. */
export function removeMargin(
  m: MarketAccounts,
  a: { owner: Address; position: Address; ownerUsdc: Address; amount: bigint },
): Instruction {
  return changeMargin(TAG.removeMargin, m, a);
}

/**
 * Tag 20: owner (s,w), market (w), SRC, position (w), owner USDC (w), margin vault (w),
 * LP vault (w), fee vault (w), protocol vault (w), TOK.
 */
export function closePosition(
  m: MarketAccounts,
  a: {
    owner: Address;
    position: Address;
    ownerUsdc: Address;
    maxPending: number;
    minPayout: bigint;
  },
): Instruction {
  return ix(
    m,
    [
      sw(a.owner),
      w(m.market),
      ...src(m),
      w(a.position),
      w(a.ownerUsdc),
      w(m.marginVault),
      w(m.lpVault),
      w(m.feeVault),
      w(m.protocolVault),
      r(TOKEN_PROGRAM),
    ],
    TAG.closePosition,
    u8(a.maxPending),
    u64(a.minPayout),
  );
}

/** `liquidate_position` (09 §9.2 tag 21): anyone, paid the liquidation reward (03 §3.8). */
export function liquidatePosition(
  m: MarketAccounts,
  a: { liquidator: Address; position: Address; liquidatorUsdc: Address },
): Instruction {
  return ix(
    m,
    [
      s(a.liquidator),
      w(m.market),
      ...src(m),
      w(a.position),
      w(a.liquidatorUsdc),
      w(m.marginVault),
      w(m.lpVault),
      w(m.feeVault),
      r(TOKEN_PROGRAM),
    ],
    TAG.liquidatePosition,
  );
}

/** `settle_position` (09 §9.2 tag 22): anyone, on a sealed series or a frozen market (03 §3.9). */
export function settlePosition(
  m: MarketAccounts,
  a: { signer: Address; position: Address },
): Instruction {
  return ix(
    m,
    [
      s(a.signer),
      w(m.market),
      ...src(m),
      w(a.position),
      w(m.marginVault),
      w(m.lpVault),
      w(m.feeVault),
      r(TOKEN_PROGRAM),
    ],
    TAG.settlePosition,
  );
}

/**
 * Tag 23: anyone (s), market (w), position (w), owner (w), owner USDC (w), margin vault (w), TOK.
 * `ownerUsdc` must be a token account whose owner is the position's owner.
 */
export function claimPosition(
  m: MarketAccounts,
  a: { signer: Address; position: Address; owner: Address; ownerUsdc: Address },
): Instruction {
  return ix(
    m,
    [
      s(a.signer),
      w(m.market),
      w(a.position),
      w(a.owner),
      w(a.ownerUsdc),
      w(m.marginVault),
      w(m.lpVault),
      w(m.feeVault),
      r(TOKEN_PROGRAM),
    ],
    TAG.claimPosition,
  );
}
