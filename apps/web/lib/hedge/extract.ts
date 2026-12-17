/**
 * Pure extraction for the Hedge screen from what the pinned Rise package (0.12.1) returns:
 * a trader's perp positions from its trader-state snapshot, and each market's mark from the
 * decoded perp asset map. No byte offsets here: Rise's schema and decoder did that work.
 */

import type { PerpAssetMap, TraderStateSnapshotResponse } from "@ellipsis-labs/rise";
import { z } from "zod";

/** One open perp position: a non-zero `basePositionLots` in one subaccount. */
export interface RawPosition {
  subaccount: number;
  symbol: string;
  baseLots: bigint;
}

const Lots = z.string().regex(/^-?\d+$/);

/**
 * Every non-zero position of every subaccount, in subaccount then snapshot order. Throws when a
 * lot count is not an integer string (Rise types it as a string; nothing is coerced).
 */
export function positionsFromState(state: TraderStateSnapshotResponse): RawPosition[] {
  const out: RawPosition[] = [];
  for (const sub of state.snapshot.subaccounts) {
    for (const p of sub.positions) {
      const lots = BigInt(Lots.parse(p.basePositionLots));
      if (lots !== 0n)
        out.push({ subaccount: sub.subaccountIndex, symbol: p.symbol, baseLots: lots });
    }
  }
  return out;
}

/** A market's price fields from the perp asset map (05 §5.3, §5.4). */
export interface MarkInfo {
  symbol: string;
  assetId: number;
  /** `mark_price.ticks` and the slot it was stamped at. */
  markTicks: bigint;
  markSlot: bigint;
  tickSize: bigint;
  baseLotDecimals: number;
}

/** Symbol → mark fields, for every entry of the decoded map. */
export function marksFromAssetMap(map: PerpAssetMap): Map<string, MarkInfo> {
  const out = new Map<string, MarkInfo>();
  for (const { key, value } of map.metadata.entries) {
    const symbol = String(key);
    out.set(symbol, {
      symbol,
      assetId: value.staticMarketParams.assetId,
      markTicks: value.oraclePrice.markPrice.price.ticks,
      markSlot: value.oraclePrice.markPrice.price.slot,
      tickSize: value.staticMarketParams.tickSize,
      baseLotDecimals: value.staticMarketParams.baseLotDecimals,
    });
  }
  return out;
}

/** JSON form of the Hedge route's body. Integers are decimal strings. */
export interface HedgePositionJson {
  subaccount: number;
  symbol: string;
  baseLots: string;
  /** Null when the symbol is not in the perp asset map. */
  markTicks: string | null;
  tickSize: string | null;
  baseLotDecimals: number | null;
}

export interface HedgeResponse {
  authority: string;
  /** Slot of Phoenix's trader-state snapshot. */
  traderSlot: number;
  /** Slot the perp asset map was read at. */
  markSlot: number;
  /** False when Phoenix has no trader account for this authority. */
  traderExists: boolean;
  positions: HedgePositionJson[];
}

export const HedgeResponseSchema = z.object({
  authority: z.string(),
  traderSlot: z.number().int(),
  markSlot: z.number().int(),
  traderExists: z.boolean(),
  positions: z.array(
    z.object({
      subaccount: z.number().int(),
      symbol: z.string(),
      baseLots: Lots,
      markTicks: Lots.nullable(),
      tickSize: Lots.nullable(),
      baseLotDecimals: z.number().int().nullable(),
    }),
  ),
});

/** Join positions with their market's mark into the route's body. */
export function hedgeResponse(
  authority: string,
  state: TraderStateSnapshotResponse,
  marks: ReadonlyMap<string, MarkInfo>,
  markSlot: number,
): HedgeResponse {
  return {
    authority,
    traderSlot: state.slot,
    markSlot,
    traderExists: state.snapshot.subaccounts.length > 0,
    positions: positionsFromState(state).map((p) => {
      const m = marks.get(p.symbol);
      return {
        subaccount: p.subaccount,
        symbol: p.symbol,
        baseLots: p.baseLots.toString(),
        markTicks: m ? m.markTicks.toString() : null,
        tickSize: m ? m.tickSize.toString() : null,
        baseLotDecimals: m ? m.baseLotDecimals : null,
      };
    }),
  };
}
