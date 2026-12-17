/**
 * Constants the SDK needs: the addresses of 05 §5.2 and 09 §9.1, and the hard constants of
 * 03 §3.2 used by the feed and state rules. The program's own copies are in
 * `programs/funding/src/consts.rs` and `crates/funding-math/src/params.rs`; the golden vectors
 * pin both sides (plan/P5.md task 3).
 */

import { address } from "@solana/kit";

/** Phoenix program (05 §5.2). The owner of the Phoenix market accounts on every build. */
export const PHOENIX_PROGRAM = address("EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih");
/** Phoenix perp asset map on mainnet, the mainnet build's source account (05 §5.2). */
export const PERP_ASSET_MAP = address("2nHGAaEw3D5dd4hVueaUNoygkQFmoeKqRQWnSPqSMFUC");
/** Standard USDC; a mainnet `Config.usdc_mint` MUST equal it (09 §9.1). */
export const USDC_MINT = address("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
/** The legacy SPL Token program, the only one accepted (09 §9.1). */
export const TOKEN_PROGRAM = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
/** The associated token account program. */
export const ASSOCIATED_TOKEN_PROGRAM = address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
/** The system program. */
export const SYSTEM_PROGRAM = address("11111111111111111111111111111111");
/** The compute budget program. */
export const COMPUTE_BUDGET_PROGRAM = address("ComputeBudget111111111111111111111111111111");
/** The Clock sysvar. */
export const CLOCK_SYSVAR = address("SysvarC1ock11111111111111111111111111111111");

/** Mainnet-beta's genesis hash. */
export const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
/** Devnet's genesis hash. */
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

/**
 * The founders' devnet deployment (05 §5.2): the addresses the `devnet-ids` build of the program
 * and the mock compiles in (Q131 (a)). The default for a devnet `Network` in the indexer and the
 * app; configuration may still override them. The test USDC mint is created at deployment and
 * is always configured.
 */
export const DEVNET_PROGRAM_ID = address("GSygvnDx98Aa5Dg7BswavEPUyvu8b55LR2Rm8o7vFtDb");
/** The devnet mock source program (05 §5.2, ADR-0007 §3). */
export const DEVNET_SOURCE_PROGRAM = address("GNEi6BwX9xdUWDsh9D7wFoLyjYf5sMXTYLKAFLogYw95");
/** The devnet mock source account (05 §5.2, ADR-0007 §3). */
export const DEVNET_SOURCE_ACCOUNT = address("GqHtCKD2nxBqp9mgiU7nd2p5DXkfWm6VeDdkpirLw4at");

/** Seconds per print (ADR-0004). */
export const HOUR = 3600n;
/** 03 §3.2: the freeze timeout after the first missed print. */
export const FREEZE_TIMEOUT_SECS = 86_400n;
/** 03 §3.2, 04 §4.10: the freeze timeout while a Phoenix pause is recorded. */
export const PAUSE_FREEZE_TIMEOUT_SECS = 172_800n;
/** 03 §3.2: the LP lock after each deposit. */
export const LP_LOCK_SECS = 86_400n;
/** 03 §3.2: tenor bounds in prints. */
export const MIN_TENOR_PRINTS = 24n;
export const MAX_TENOR_PRINTS = 744n;
/** 03 §3.2: the anchor's trailing window. */
export const ANCHOR_WINDOW = 24;
/** 03 §3.2: series slots per market. */
export const SERIES_SLOTS = 32;
/** 03 §3.2: fee-vesting buckets per market. */
export const FEE_BUCKETS = 25;
/** 1e18 (ADR-0003). */
export const WAD = 10n ** 18n;
/** 03 §3.2: the hard ceiling of `cap` and of a raw print, WAD (10%/h; 04 §4.3 `AboveHardCeiling`). */
export const MAX_CAP_WAD = 10n ** 15n;
export const U64_MAX = 2n ** 64n - 1n;

/** Account discriminators (09 §9.1, Q38). */
export const DISCRIMINATOR = {
  Config: 1,
  Market: 2,
  Position: 3,
  LpPosition: 4,
  Permit: 5,
} as const;
/** Every layout starts at version 1 (Q38). */
export const LAYOUT_VERSION = 1;

/** Bits of `Market.flags` (09 §9.1). */
export const MARKET_FLAG = {
  opensPaused: 1,
  depositsPaused: 2,
  syncPaused: 4,
  insolvent: 8,
} as const;
/** Bits of `Config.flags` (09 §9.1). */
export const CONFIG_FLAG = { opensPaused: 1, depositsPaused: 2 } as const;
/** Bits of `Permit.bits` (09 §9.1). */
export const PERMIT_BIT = { lp: 1, trader: 2 } as const;

/** Vault kinds, the `kind` seed of `["vault", market, kind]` (09 §9.1). */
export const VaultKind = { Lp: 0, FeeVesting: 1, Margin: 2, ProtocolFee: 3 } as const;
export type VaultKind = (typeof VaultKind)[keyof typeof VaultKind];

/** Instruction tags (09 §9.2). */
export const TAG = {
  initConfig: 0,
  queueConfigChange: 1,
  executeConfigChange: 2,
  cancelConfigChange: 3,
  setGlobalFlags: 4,
  createMarket: 5,
  goLive: 6,
  setMarketFlags: 7,
  queueParams: 8,
  executeParams: 9,
  cancelParams: 10,
  setPermit: 11,
  sweepProtocolFees: 12,
  syncMarket: 13,
  freezeMarket: 14,
  depositLiquidity: 15,
  withdrawLiquidity: 16,
  openPosition: 17,
  addMargin: 18,
  removeMargin: 19,
  closePosition: 20,
  liquidatePosition: 21,
  settlePosition: 22,
  claimPosition: 23,
} as const;

/** `sync_market`'s return data (09 §9.2 tag 13). */
export const SYNC_OUTCOME = ["UpToDate", "Applied", "PhoenixPaused", "Frozen"] as const;
export type SyncOutcome = (typeof SYNC_OUTCOME)[number];
