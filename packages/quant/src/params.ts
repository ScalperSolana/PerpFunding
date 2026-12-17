/** Hard constants and market parameters of 03 §3.2, with their validation. */

import { fail } from "./errors.ts";

const USDC = 1_000_000n;

// Hard constants (03 §3.2).
export const MAX_CAP_WAD = 10n ** 15n;
export const MAX_ANCHOR_STEP_WAD = 2n * 10n ** 12n;
export const FEE_BPS_MIN = 4n;
export const FEE_BPS_MAX = 30n;
export const LP_FEE_SHARE_PCT = 80n;
export const LP_LOCK_SECS = 86_400n;
export const FEE_VEST_SECS = 86_400n;
export const FREEZE_TIMEOUT_SECS = 86_400n;
export const PARAM_DELAY_SECS = 86_400n;
export const MIN_TENOR_PRINTS = 24n;
export const MAX_TENOR_PRINTS = 744n;
export const SERIES_SLOTS = 32;
export const ANCHOR_WINDOW = 24;
export const MIN_WARMUP_PRINTS = 24n;
export const LIQ_REWARD_BPS = 25n;
export const LIQ_REWARD_MAX = 50n * USDC;
export const LIQ_TOTAL_BPS = 50n;
export const VIRTUAL_NAV = 1_000_000_000n;
export const VIRTUAL_SHARES = 1_000_000_000n;
export const MAX_MARKET_OI_ATOMS = 10n ** 14n;
export const MAX_LP_ATOMS = 10n ** 15n;
export const MAX_PRINTS = 2n ** 20n;
export const MAX_SYNC_EPOCHS = 48n;
/** Freeze timeout after a recorded Phoenix pause (03 §3.13, 04 §4.10, ADR-0009). */
export const PAUSE_FREEZE_TIMEOUT_SECS = 172_800n;
export const Y_LIMIT = 32n;
export const MIN_BUFFER_FLOOR_MAINNET = 5_000n * USDC;
export const MIN_BUFFER_FLOOR_DEVNET = 0n;
export const FEE_BUCKETS = 25;
export const BPS = 10_000n;
export const BPS_WAD = 10n ** 14n; // one basis point of notional, in WAD

/** Market parameters (03 §3.2), in the storage order of 09 §9.1. */
export interface MarketParams {
  cap: bigint;
  warmupPrints: bigint;
  anchorStep: bigint;
  halfSpread: bigint;
  slope: bigint;
  refNotional: bigint;
  refPrints: bigint;
  openFeeBps: bigint;
  closeFeeBps: bigint;
  imBps: bigint;
  mmBps: bigint;
  minNotional: bigint;
  maxNotional: bigint;
  maxOi: bigint;
  bufferFloor: bigint;
  bufferBps: bigint;
  minNavToOpen: bigint;
  minDeposit: bigint;
  maxMarkAgeSlots: bigint;
  permissioned: boolean;
}

/** Beta defaults of 03 §3.2 ("true for the canary" for `permissioned`). */
export const DEFAULTS: Readonly<MarketParams> = Object.freeze({
  cap: 4n * 10n ** 14n,
  warmupPrints: 168n,
  anchorStep: 2n * 10n ** 12n,
  halfSpread: 10n ** 12n,
  slope: 5n * 10n ** 13n,
  refNotional: 50_000n * USDC,
  refPrints: 720n,
  openFeeBps: 5n,
  closeFeeBps: 5n,
  imBps: 200n,
  mmBps: 100n,
  minNotional: 100n * USDC,
  maxNotional: 10_000n * USDC,
  maxOi: 250_000n * USDC,
  bufferFloor: 5_000n * USDC,
  bufferBps: 1_000n,
  minNavToOpen: 100_000n * USDC,
  minDeposit: 10n * USDC,
  maxMarkAgeSlots: 150n,
  permissioned: true,
});

/** The defaults with permits switched off, for backtests and tests where permits play no part. */
export const OPEN_DEFAULTS: Readonly<MarketParams> = Object.freeze({
  ...DEFAULTS,
  permissioned: false,
});

export type Build = "mainnet" | "devnet";

/** Validation rules of 03 §3.2. Throws `InvalidParams` on the first rule that fails. */
export function validateParams(p: MarketParams, build: Build = "mainnet"): void {
  const bad = (why: string): never => fail("InvalidParams", why);
  if (!(p.cap > 0n && p.cap <= MAX_CAP_WAD)) bad("cap");
  if (p.warmupPrints < MIN_WARMUP_PRINTS) bad("warmup_prints");
  if (!(p.anchorStep > 0n && p.anchorStep <= MAX_ANCHOR_STEP_WAD)) bad("anchor_step");
  if (!(p.halfSpread >= 0n && p.halfSpread <= p.cap)) bad("half_spread");
  if (!(p.slope >= 0n && p.slope <= p.cap)) bad("slope");
  if (!(p.refNotional > 0n && p.refPrints > 0n)) bad("ref");
  if (p.maxOi * MAX_TENOR_PRINTS > Y_LIMIT * p.refNotional * p.refPrints) bad("ref vs max_oi");
  for (const f of [p.openFeeBps, p.closeFeeBps]) {
    if (f < FEE_BPS_MIN || f > FEE_BPS_MAX) bad("fee bps");
  }
  if (p.openFeeBps * BPS_WAD < p.cap) bad("open_fee_bps vs cap");
  if (p.mmBps * BPS_WAD < 24n * p.cap) bad("cap-to-margin");
  if (p.imBps < p.mmBps + 100n) bad("im_bps");
  if (!(p.minNotional > 0n && p.minNotional <= p.maxNotional)) bad("notional bounds");
  if (p.maxOi > MAX_MARKET_OI_ATOMS) bad("max_oi");
  const floor = build === "mainnet" ? MIN_BUFFER_FLOOR_MAINNET : MIN_BUFFER_FLOOR_DEVNET;
  if (p.bufferFloor < floor) bad("buffer_floor");
  if (p.minDeposit <= 0n) bad("min_deposit");
  if (p.maxMarkAgeSlots <= 0n) bad("max_mark_age_slots");
}
