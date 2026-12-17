/**
 * Zod schema of the app's `/api/funding` body, so the browser validates what it receives like any
 * other external response (engineering-rules §4). It mirrors `FundingSnapshot` in types.ts.
 */

import { z } from "zod";
import type { FundingSnapshot, MarketHistory } from "./types.ts";

const Int = z.number().int();
const WadString = z.string().regex(/^-?\d+$/);

const PrintJson = z.object({
  ts: Int,
  boundary: Int,
  pct: z.string(),
  wad: WadString,
  late: z.boolean(),
});

const MeanJson = z.object({ wad: WadString.nullable(), count: Int, hours: Int });

const MarketOk = z.object({
  symbol: z.string(),
  ok: z.literal(true),
  last: PrintJson,
  means: z.object({ h24: MeanJson, d7: MeanJson, d30: MeanJson }),
  recent: z.array(PrintJson),
  missing: z.array(Int),
  fetchedAt: Int,
  staleReason: z.string().optional(),
});

const MarketErr = z.object({
  symbol: z.string(),
  ok: z.literal(false),
  error: z.string(),
  fetchedAt: Int,
});

export const FundingSnapshotSchema = z.object({
  source: z.literal("phoenix-external"),
  generatedAt: Int,
  markets: z.array(z.discriminatedUnion("ok", [MarketOk, MarketErr])),
});

export function parseSnapshot(raw: unknown): FundingSnapshot {
  return FundingSnapshotSchema.parse(raw) as FundingSnapshot;
}

export const MarketHistorySchema = z.discriminatedUnion("ok", [
  z.object({
    source: z.literal("phoenix-external"),
    symbol: z.string(),
    ok: z.literal(true),
    prints: z.array(PrintJson),
    fetchedAt: Int,
    staleReason: z.string().optional(),
  }),
  z.object({
    source: z.literal("phoenix-external"),
    symbol: z.string(),
    ok: z.literal(false),
    error: z.string(),
    fetchedAt: Int,
  }),
]);

export function parseHistory(raw: unknown): MarketHistory {
  return MarketHistorySchema.parse(raw) as MarketHistory;
}
