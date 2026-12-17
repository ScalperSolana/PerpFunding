/**
 * The Hedge screen's mapping from one Phoenix perp position to a proposal.
 *
 * Public edition: a stub. The types are real; `hedgeRow` throws `PrivateModelError`. The model is
 * private (../PRIVATE.md); the live site runs it at https://perpfunding.trade/app/hedge.
 */

import { DEFAULTS, type MarketParams } from "@funding/quant/params";
import type { AnchorSeed } from "./indicative.ts";
import { PrivateModelError } from "./private.ts";
import type { Side, Ticket } from "./ticket.ts";

/** One perp position as read from Phoenix. */
export interface PerpPosition {
  /** Phoenix subaccount (0 cross margin, 1 to 100 isolated). */
  subaccount: number;
  symbol: string;
  /** Signed base lots: positive long, negative short. */
  baseLots: bigint;
  /** Mark price in ticks and the tick size, from the perp asset map; null when not read. */
  markTicks: bigint | null;
  tickSize: bigint | null;
}

/** What the app knows about the position's market. */
export interface HedgeMarket {
  /** PerpFunding plans a rate market for this asset. */
  listed: boolean;
  /** The latest Phoenix print, raw, WAD, and its boundary; null when not read. */
  latest: { wad: bigint; boundary: number } | null;
  /** The indicative anchor; null when not computed. */
  anchor: AnchorSeed | null;
}

export type HedgeStatus = "proposal" | "unlisted" | "below-min" | "no-mark" | "no-print";

export interface Funding {
  /** The print used: the latest Phoenix print, raw, WAD. */
  print: bigint;
  /** What the perp holder receives in one hour at that print, atoms; negative when they pay. */
  perHour: bigint;
  /** The same × 24. */
  perDay: bigint;
}

export interface Proposal {
  side: Side;
  /** Proposed notional, atoms. */
  notional: bigint;
  /** True when the perp notional is above the market's maximum, so the proposal is capped. */
  capped: boolean;
  /** Perp notional minus the proposed notional, atoms. */
  unhedged: bigint;
  /** Proposed expiry boundary and its tenor in prints. */
  expiry: number;
  tenor: number;
  /** The indicative ticket at that size and expiry; null when the anchor is unavailable. */
  ticket: Ticket | null;
  /** Why `ticket` is null. */
  quoteUnavailable: "no-anchor" | "incomplete" | "ceiling" | null;
}

export interface HedgeRow {
  position: PerpPosition;
  /** The position's notional at mark, atoms; null without a mark. */
  notional: bigint | null;
  status: HedgeStatus;
  funding: Funding | null;
  proposal: Proposal | null;
}

/** The proposal for one position. Private model. */
export function hedgeRow(
  _pos: PerpPosition,
  _market: HedgeMarket,
  _params: Readonly<MarketParams> = DEFAULTS,
): HedgeRow {
  throw new PrivateModelError("/app/hedge");
}
