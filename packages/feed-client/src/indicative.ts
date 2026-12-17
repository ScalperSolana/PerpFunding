/**
 * Indicative quotes: what a new pool would quote now from Phoenix's real prints.
 *
 * Public edition: a stub. The types are real; every function that prices throws
 * `PrivateModelError`. The model is private (../PRIVATE.md); the live site quotes with it on
 * https://perpfunding.trade/app/trade (its /app/curve redirects there since the markets went live).
 */

import { DEFAULTS, type MarketParams } from "@funding/quant/params";
import type { Side } from "@funding/quant/pnl";
import type { Expiry } from "./expiries.ts";
import { PrivateModelError } from "./private.ts";
import type { Print } from "./types.ts";

export type AnchorSeed =
  | {
      ok: true;
      /** The anchor after the last warm-up print, WAD per hour. */
      anchor: bigint;
      /** Boundaries of the first and last print used. */
      first: number;
      last: number;
      /** Prints used. */
      prints: number;
      /** Prints of the window that were capped. */
      capped: number;
    }
  | {
      ok: false;
      reason: "incomplete" | "ceiling";
      need: number;
      have: number;
      /** Boundaries without a print, or the prints above the ceiling. */
      at: number[];
    };

/** The anchor a market would have at the end of its warm-up. Private model. */
export function warmupAnchor(
  _prints: readonly Print[],
  _params: Readonly<MarketParams> = DEFAULTS,
): AnchorSeed {
  throw new PrivateModelError("/app/curve");
}

export interface IndicativeQuote {
  /** The fixed rate per hour, WAD, unclamped. */
  rate: bigint;
  /** Within the cap; out of bounds means an open would fail. */
  inBounds: boolean;
}

/** One side's quote for a trade of `notional` atoms, `prints` prints from expiry. Private model. */
export function indicativeQuote(
  _anchor: bigint,
  _side: Side,
  _notional: bigint,
  _prints: number,
  _params: Readonly<MarketParams> = DEFAULTS,
): IndicativeQuote {
  throw new PrivateModelError("/app/curve");
}

export interface CurveRow {
  expiry: Expiry;
  long: IndicativeQuote;
  short: IndicativeQuote;
}

/** Long and Short quotes for every valid expiry from `lastBoundary`. Private model. */
export function indicativeCurve(
  _anchor: bigint,
  _lastBoundary: number,
  _notional: bigint,
  _params: Readonly<MarketParams> = DEFAULTS,
): CurveRow[] {
  throw new PrivateModelError("/app/curve");
}
