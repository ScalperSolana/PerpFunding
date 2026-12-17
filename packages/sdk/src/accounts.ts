/**
 * The program's accounts (09 §9.1) and their decoders. Every decoder checks the length, the
 * discriminator and the layout version, as the program does on-chain (07 §7.2); the caller
 * checks the account's owner against the program id. Offsets are those of the `state` module's
 * layout tests (`programs/funding/src/state/*.rs`) and are pinned by the golden vectors.
 */

import type { Address } from "@solana/kit";

import { Reader } from "./bytes.ts";
import {
  ANCHOR_WINDOW,
  DISCRIMINATOR,
  FEE_BUCKETS,
  LAYOUT_VERSION,
  SERIES_SLOTS,
} from "./constants.ts";
import type { MarketParams } from "./params.ts";

export class AccountDecodeError extends Error {
  override name = "AccountDecodeError";
}

function header(data: Uint8Array, kind: keyof typeof DISCRIMINATOR, len: number): Reader {
  if (data.length !== len) {
    throw new AccountDecodeError(`${kind}: ${data.length} bytes, expected ${len}`);
  }
  if (data[0] !== DISCRIMINATOR[kind]) {
    throw new AccountDecodeError(
      `${kind}: discriminator ${data[0]}, expected ${DISCRIMINATOR[kind]}`,
    );
  }
  if (data[1] !== LAYOUT_VERSION) {
    throw new AccountDecodeError(`${kind}: layout version ${data[1]}, expected ${LAYOUT_VERSION}`);
  }
  return new Reader(data, 2);
}

export interface Config {
  bump: number;
  /** bit 0 `opens_paused`, bit 1 `deposits_paused` (all markets). */
  flags: number;
  admin: Address;
  guardian: Address;
  usdcMint: Address;
  treasury: Address;
  /** 0 none, 1 admin, 2 guardian, 3 treasury. */
  pendingKind: number;
  pendingKey: Address;
  pendingEta: bigint;
}

export const CONFIG_LEN = 176;

/** `Config` (09 §9.1), 176 bytes. */
export function decodeConfig(data: Uint8Array): Config {
  const r = header(data, "Config", CONFIG_LEN);
  const bump = r.u8();
  const flags = r.u8();
  const admin = r.address();
  const guardian = r.address();
  const usdcMint = r.address();
  const treasury = r.address();
  const pendingKind = r.u8();
  const pendingKey = r.address();
  r.skip(3);
  const pendingEta = r.i64();
  return { bump, flags, admin, guardian, usdcMint, treasury, pendingKind, pendingKey, pendingEta };
}

export interface LpPosition {
  bump: number;
  market: Address;
  owner: Address;
  shares: bigint;
  lockUntil: bigint;
}

export const LP_POSITION_LEN = 88;

/** `LpPosition` (09 §9.1), 88 bytes. */
export function decodeLpPosition(data: Uint8Array): LpPosition {
  const r = header(data, "LpPosition", LP_POSITION_LEN);
  const bump = r.u8();
  const market = r.address();
  const owner = r.address();
  r.skip(5);
  return { bump, market, owner, shares: r.u64(), lockUntil: r.i64() };
}

export interface Permit {
  bump: number;
  market: Address;
  wallet: Address;
  /** bit 0 LP, bit 1 trader. */
  bits: number;
}

export const PERMIT_LEN = 72;

/** `Permit` (09 §9.1), 72 bytes. */
export function decodePermit(data: Uint8Array): Permit {
  const r = header(data, "Permit", PERMIT_LEN);
  return { bump: r.u8(), market: r.address(), wallet: r.address(), bits: r.u8() };
}

export interface TokenAccount {
  mint: Address;
  owner: Address;
  amount: bigint;
}

/** An SPL Token account (165 bytes, initialized or frozen). */
export function decodeTokenAccount(data: Uint8Array): TokenAccount {
  if (data.length !== 165) throw new AccountDecodeError(`token account: ${data.length} bytes`);
  const state = data[108];
  if (state !== 1 && state !== 2) throw new AccountDecodeError("token account: not initialized");
  const r = new Reader(data);
  return { mint: r.address(), owner: r.address(), amount: r.u64() };
}

/** A fee-vesting bucket (03 §3.10). */
export interface FeeBucket {
  start: bigint;
  total: bigint;
  vested: bigint;
}

/** `SeriesSlot` state values (09 §9.1). */
export type SeriesState = "Empty" | "Live" | "Sealed";

/** One slot of the series table (09 §9.1). */
export interface SeriesSlot {
  state: SeriesState;
  expiryK: number;
  /** Open positions. */
  count: number;
  /** Σ N. */
  g: bigint;
  /** 03 §3.4; `a` is also the curve inventory `U`. */
  a: bigint;
  b: bigint;
  c: bigint;
  /** Valid when `Sealed`. */
  expiryIndex: bigint;
  /** `A_L`, Σ N over the Long positions (spec 0.4.0, ADR-0010); `A_S = a − gLong`. */
  gLong: bigint;
  /** `B_L`; `B_S = b − bLong`. */
  bLong: bigint;
  /** `C_L`; `C_S = c − cLong`. */
  cLong: bigint;
}

export type MarketStatus = "Warmup" | "Live" | "Frozen";

/** `Market` (09 §9.1). */
export interface Market {
  bump: number;
  status: MarketStatus;
  /** bit 0 `opens_paused`, bit 1 `deposits_paused`, bit 2 `sync_paused`, bit 3 `insolvent`. */
  flags: number;
  vaultBumps: readonly [number, number, number, number];
  baseLotDecimals: number;
  sourceSlot: number;
  assetId: number;
  symbol: string;
  phoenixMarket: Address;
  tickSize: bigint;
  params: MarketParams;
  pendingParams: MarketParams;
  paramsEta: bigint;
  genesisBoundary: bigint;
  lastK: number;
  srcCum: bigint;
  index: bigint;
  anchor: bigint;
  ring: readonly bigint[];
  ringSum: bigint;
  ringPos: number;
  warmupSum: bigint;
  lastMark: bigint;
  lastSyncSlot: bigint;
  lastSyncTs: bigint;
  frozenAt: bigint;
  pauseSeen: number;
  lpCash: bigint;
  totalShares: bigint;
  grossOi: bigint;
  openPositions: number;
  marginTotal: bigint;
  claimableTotal: bigint;
  protocolFees: bigint;
  unvestedFees: bigint;
  badDebt: bigint;
  unfundedTotal: bigint;
  feeBuckets: readonly FeeBucket[];
  series: readonly SeriesSlot[];
}

export type PositionStatus = "Open" | "Settled" | "Liquidated" | "Unfunded";

/** `Position` (09 §9.1). */
export interface Position {
  bump: number;
  status: PositionStatus;
  /** +1 Long or −1 Short. */
  side: 1 | -1;
  closeFeeBps: number;
  market: Address;
  owner: Address;
  nonce: bigint;
  notional: bigint;
  fixedRate: bigint;
  kOpen: number;
  expiryK: number;
  indexOpen: bigint;
  margin: bigint;
  im: bigint;
  mm: bigint;
  openFee: bigint;
  claimable: bigint;
  unfunded: bigint;
  openedAt: bigint;
}

const MARKET_STATUS: readonly MarketStatus[] = ["Warmup", "Live", "Frozen"];
const SERIES_STATE: readonly SeriesState[] = ["Empty", "Live", "Sealed"];
const POSITION_STATUS: Record<number, PositionStatus> = {
  1: "Open",
  2: "Settled",
  3: "Liquidated",
  4: "Unfunded",
};

function pick<T>(table: Readonly<Record<number, T>>, v: number, what: string): T {
  const x = table[v];
  if (x === undefined) throw new AccountDecodeError(`${what}: unknown value ${v}`);
  return x;
}

/** `MarketParamsData`: the stored `MarketParams`, with padding, 160 bytes. */
function readStoredParams(r: Reader): MarketParams {
  const cap = r.i128();
  const warmupPrints = r.u32();
  r.skip(4);
  const anchorStep = r.i128();
  const halfSpread = r.i128();
  const slope = r.i128();
  const refNotional = r.u64();
  const refPrints = r.u32();
  const openFeeBps = r.u16();
  const closeFeeBps = r.u16();
  const imBps = r.u16();
  const mmBps = r.u16();
  r.skip(4);
  const minNotional = r.u64();
  const maxNotional = r.u64();
  const maxOi = r.u64();
  const bufferFloor = r.u64();
  const bufferBps = r.u16();
  r.skip(6);
  const minNavToOpen = r.u64();
  const minDeposit = r.u64();
  const maxMarkAgeSlots = r.u32();
  const permissioned = r.u8();
  r.skip(3);
  return {
    cap,
    warmupPrints,
    anchorStep,
    halfSpread,
    slope,
    refNotional,
    refPrints,
    openFeeBps,
    closeFeeBps,
    imBps,
    mmBps,
    minNotional,
    maxNotional,
    maxOi,
    bufferFloor,
    bufferBps,
    minNavToOpen,
    minDeposit,
    maxMarkAgeSlots,
    permissioned,
  };
}

/** `SeriesSlot`, 128 bytes (spec 0.4.0). */
function readSeriesSlot(r: Reader): SeriesSlot {
  const state = pick(SERIES_STATE, r.u8(), "SeriesSlot.state");
  r.skip(3);
  const expiryK = r.u32();
  const count = r.u32();
  r.skip(4);
  return {
    state,
    expiryK,
    count,
    g: r.u64(),
    a: r.i128(),
    b: r.i128(),
    c: r.i128(),
    expiryIndex: r.i128(),
    gLong: r.u64(),
    bLong: r.i128(),
    cLong: r.i128(),
  };
}

export const MARKET_LEN = 5696;

/**
 * `Market` (09 §9.1), 5,696 bytes: the layout of spec 0.4.0 (review finding R4-01: per-side
 * aggregates appended to each `SeriesSlot`). Offsets are pinned by the `layout_market` test of
 * `programs/funding/src/state/market.rs`.
 */
export function decodeMarket(data: Uint8Array): Market {
  const r = header(data, "Market", MARKET_LEN);
  const bump = r.u8();
  const status = pick(MARKET_STATUS, r.u8(), "Market.status");
  const flags = r.u8();
  const vaultBumps = [r.u8(), r.u8(), r.u8(), r.u8()] as const;
  const baseLotDecimals = r.i8();
  const sourceSlot = r.u16();
  const assetId = r.u32();
  const symbol = new TextDecoder().decode(r.bytes(16)).replace(/\0+$/, "");
  const phoenixMarket = r.address();
  const tickSize = r.u64();
  const params = readStoredParams(r);
  const pendingParams = readStoredParams(r);
  const paramsEta = r.i64();
  const genesisBoundary = r.i64();
  const lastK = r.u32();
  r.skip(4);
  const srcCum = r.i64();
  const index = r.i128();
  const anchor = r.i128();
  const ring = Array.from({ length: ANCHOR_WINDOW }, () => r.i128());
  const ringSum = r.i128();
  const ringPos = r.u8();
  r.skip(7);
  const warmupSum = r.i128();
  const lastMark = r.u64();
  const lastSyncSlot = r.u64();
  const lastSyncTs = r.i64();
  const frozenAt = r.i64();
  const pauseSeen = r.u8();
  r.skip(7);
  const lpCash = r.u64();
  const totalShares = r.u64();
  const grossOi = r.u64();
  const openPositions = r.u32();
  r.skip(4);
  const marginTotal = r.u64();
  const claimableTotal = r.u64();
  const protocolFees = r.u64();
  const unvestedFees = r.u64();
  const badDebt = r.u64();
  const unfundedTotal = r.u64();
  const feeBuckets = Array.from({ length: FEE_BUCKETS }, () => ({
    start: r.i64(),
    total: r.u64(),
    vested: r.u64(),
  }));
  const series = Array.from({ length: SERIES_SLOTS }, () => readSeriesSlot(r));
  return {
    bump,
    status,
    flags,
    vaultBumps,
    baseLotDecimals,
    sourceSlot,
    assetId,
    symbol,
    phoenixMarket,
    tickSize,
    params,
    pendingParams,
    paramsEta,
    genesisBoundary,
    lastK,
    srcCum,
    index,
    anchor,
    ring,
    ringSum,
    ringPos,
    warmupSum,
    lastMark,
    lastSyncSlot,
    lastSyncTs,
    frozenAt,
    pauseSeen,
    lpCash,
    totalShares,
    grossOi,
    openPositions,
    marginTotal,
    claimableTotal,
    protocolFees,
    unvestedFees,
    badDebt,
    unfundedTotal,
    feeBuckets,
    series,
  };
}

export const POSITION_LEN = 184;

/** `Position` (09 §9.1), 184 bytes (unchanged by spec 0.4.0). */
export function decodePosition(data: Uint8Array): Position {
  const r = header(data, "Position", POSITION_LEN);
  const bump = r.u8();
  const status = pick(POSITION_STATUS, r.u8(), "Position.status");
  const sideByte = r.i8();
  if (sideByte !== 1 && sideByte !== -1) {
    throw new AccountDecodeError(`Position.side: ${sideByte}`);
  }
  r.skip(1);
  return {
    bump,
    status,
    side: sideByte,
    closeFeeBps: r.u16(),
    market: r.address(),
    owner: r.address(),
    nonce: r.u64(),
    notional: r.u64(),
    fixedRate: r.i128(),
    kOpen: r.u32(),
    expiryK: r.u32(),
    indexOpen: r.i128(),
    margin: r.u64(),
    im: r.u64(),
    mm: r.u64(),
    openFee: r.u64(),
    claimable: r.u64(),
    unfunded: r.u64(),
    openedAt: r.i64(),
  };
}
