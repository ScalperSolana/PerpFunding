import {
  PERMIT_BIT,
  depositLiquidity,
  openPosition,
  type Market,
  type MarketAccounts,
  type OpenArgs,
} from "@funding/sdk";
import type { Address, Instruction } from "@solana/kit";

/**
 * Invite-only markets (06 §6.5 "Market states", 09 §9.1 `Permit`, 09 §9.2 tags 15 and 17). On a
 * `permissioned` market a wallet opens only with the trader bit and deposits only with the LP
 * bit of its `Permit`; it can still view everything. Pure, for tests.
 */

/** 06 §6.5, with the copy of plan/P6-live.md §6 for `PermitRequired` (33). */
export const INVITE_ONLY = "This market is invite-only.";

/** The connected wallet's `Permit` on one market as read: `bits` is null when it has none. */
export interface WalletPermit {
  address: Address;
  bits: number | null;
}

/** What the app knows of the connected wallet's permit on one market. */
export interface PermitRead {
  /** The market is permissioned. */
  needed: boolean;
  /** Undefined until the first read, and whenever `needed` is false. */
  permit: WalletPermit | undefined;
  /** The latest read failed. */
  failed: boolean;
}

/** The bits to give `marketGates`: undefined while there is nothing (yet) to apply. */
export const gateBits = (r: PermitRead): number | null | undefined =>
  r.needed && r.permit ? r.permit.bits : undefined;

/** The bits to give the SDK's quotes (`openChecks`, `sharesForDeposit`): absent without a permit. */
export const quoteBits = (r: PermitRead): { permit?: number } =>
  r.needed && r.permit && r.permit.bits !== null ? { permit: r.permit.bits } : {};

/** Said when the latest permit read failed (as for the LP position, review 2 R2-L6). */
export const permitUnread = (action: "open" | "deposit") =>
  `Your permit for this market could not be read just now. ${action === "open" ? "Open" : "Deposit"} is off until a read succeeds.`;

/**
 * Whether Open or Deposit must wait on the permit read: a reason when the latest read failed,
 * `"reading"` before the first read (the button is off, with no reason to show yet), else null.
 */
export function permitWait(r: PermitRead, action: "open" | "deposit"): string | null {
  if (!r.needed) return null;
  if (r.failed) return permitUnread(action);
  return r.permit === undefined ? "reading" : null;
}

export const needsPermit = (market: Market): boolean => market.params.permissioned !== 0;

/**
 * Why `action` is refused for want of a permit, or null when it is not: the market is not
 * permissioned, or the wallet's permit has the action's bit (trader for Open, LP for Deposit).
 * `bits` is null when the wallet holds no permit.
 */
export function inviteGate(
  market: Market,
  bits: number | null,
  action: "open" | "deposit",
): string | null {
  if (!needsPermit(market)) return null;
  const bit = action === "open" ? PERMIT_BIT.trader : PERMIT_BIT.lp;
  return bits !== null && (bits & bit) !== 0 ? null : INVITE_ONLY;
}

/**
 * The trailing `[permit]` account of `open_position` and `deposit_liquidity` (09 §9.2): passed
 * only on a permissioned market, and only when the wallet's `Permit` account exists, since the
 * program refuses a missing account with `InvalidAccount`. It is passed whatever its bits: a
 * permit without the needed bit is the program's `PermitRequired` to report.
 */
export function permitAccount(
  market: Market,
  permit: { address: Address; exists: boolean } | null,
): { permit?: Address } {
  return needsPermit(market) && permit?.exists ? { permit: permit.address } : {};
}

/** `open_position` with the permit when it is due (the app's one open builder). */
export function buildOpen(
  accounts: MarketAccounts,
  market: Market,
  permit: { address: Address; exists: boolean } | null,
  a: OpenArgs & { owner: Address; ownerUsdc: Address },
): Promise<Instruction> {
  return openPosition(accounts, { ...a, ...permitAccount(market, permit) });
}

/** `deposit_liquidity` with the permit when it is due (the app's one deposit builder). */
export function buildDeposit(
  accounts: MarketAccounts,
  market: Market,
  permit: { address: Address; exists: boolean } | null,
  a: { owner: Address; ownerUsdc: Address; amount: bigint; minShares: bigint },
): Promise<Instruction> {
  return depositLiquidity(accounts, { ...a, ...permitAccount(market, permit) });
}
