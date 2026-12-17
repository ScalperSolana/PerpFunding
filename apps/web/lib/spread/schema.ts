/**
 * Zod schemas of `/api/spreads` and `/api/spreads/{asset}/prints`, so the browser validates what it
 * receives like any other external response (engineering-rules §4). They mirror the types in
 * model.ts; the compile-time checks below keep them in step. zod only: safe for a client module.
 */

import { z } from "zod";
import type { SpreadPrintsBody, SpreadsSnapshot } from "./model";

const Int = z.number().int();
const UnixS = Int.nonnegative();
const WadString = z.string().regex(/^-?\d+$/);
const Decimal = z.string().regex(/^-?\d+(\.\d+)?$/);
const Unit = z.literal("wad_fraction_per_hour");
const Venue = z.enum(["phoenix", "hyperliquid"]);
const Freshness = z.enum(["current", "awaiting", "stale"]);
const Pending = z.enum([
  "phoenix_missing",
  "hyperliquid_missing",
  "both_missing",
  "phoenix_duplicate",
  "hyperliquid_duplicate",
]);
const Asset = z.enum(["SOL", "BTC", "ETH"]);
const Label = z.literal("Phoenix minus Hyperliquid");

const LegBase = { venue: Venue, name: z.string(), source: z.string(), sourceNote: z.string() };

const RateLeg = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    ...LegBase,
    unit: Unit,
    intervalSeconds: Int.positive(),
    status: z.literal("settled"),
    boundary: UnixS,
    observedAt: UnixS,
    fetchedAt: UnixS,
    rateWadPerHour: WadString,
    pctPerHour: Decimal,
    simpleAnnualWad: WadString,
    late: z.boolean(),
    freshness: Freshness,
    stale: z.boolean(),
    staleReason: z.string().exactOptional(),
  }),
  z.object({
    ok: z.literal(false),
    ...LegBase,
    error: z.string(),
    fetchedAt: UnixS,
    stale: z.literal(true),
  }),
]);

const Side = z.object({
  phoenix: z.enum(["short", "long"]),
  hyperliquid: z.enum(["long", "short"]),
  swap: z.enum(["short_floating", "long_floating"]),
});

const Context = z.object({
  ticker: z.string(),
  oiUsd: Decimal.nullable(),
  basisPct: Decimal.nullable(),
  price: z.string().nullable(),
  asOf: UnixS,
  oiSides: z.enum(["one", "half_native", "unchecked"]).exactOptional(),
});

const Market = z.object({
  marketId: z.string(),
  asset: Asset,
  label: Label,
  legA: RateLeg,
  legB: RateLeg,
  pairing: z.object({
    expectedBoundary: UnixS,
    newestBoundary: UnixS.nullable(),
    status: z.enum(["paired", "pending"]),
    reason: Pending.exactOptional(),
  }),
  spread: z
    .object({
      unit: Unit,
      intervalSeconds: Int.positive(),
      boundary: UnixS,
      rateWadPerHour: WadString,
      pctPerHour: Decimal,
      simpleAnnualWad: WadString,
      direction: Side.nullable(),
      freshness: Freshness,
      stale: z.boolean(),
    })
    .nullable(),
  coingecko: z.object({
    spot: z.object({ usd: Decimal, change24hPct: Decimal.nullable(), at: UnixS }).nullable(),
    phoenix: Context.nullable(),
    hyperliquid: Context.nullable(),
    crossCheck: z.object({
      status: z.enum(["match", "diverges", "no_official_print", "unavailable"]),
      coingeckoWadPerHour: WadString.nullable(),
      asOf: UnixS.nullable(),
      officialWadPerHour: WadString.nullable(),
      boundary: UnixS.nullable(),
      differenceWad: WadString.nullable(),
      toleranceWad: WadString,
    }),
  }),
});

export const SpreadsSnapshotSchema = z.object({
  generatedAt: UnixS,
  settlement: z.object({ status: z.literal("not_live"), note: z.string() }),
  coingecko: z.object({
    attribution: z.literal("Data by CoinGecko API"),
    ok: z.boolean(),
    snapshotAt: UnixS.nullable(),
    fetchedAt: UnixS.nullable(),
    stale: z.boolean(),
    staleReason: z.string().exactOptional(),
    error: z.string().exactOptional(),
  }),
  markets: z.array(Market),
  disabled: z.array(z.object({ asset: z.string(), reason: z.string() })),
});

const PrintLeg = z
  .object({
    rateWadPerHour: WadString,
    pctPerHour: Decimal,
    observedAt: UnixS,
    late: z.boolean(),
  })
  .nullable();

const SourceState = z.object({
  source: z.string(),
  ok: z.boolean(),
  fetchedAt: UnixS,
  stale: z.boolean(),
  staleReason: z.string().exactOptional(),
  error: z.string().exactOptional(),
});

export const SpreadPrintsSchema = z.object({
  marketId: z.string(),
  asset: Asset,
  label: Label,
  unit: Unit,
  intervalSeconds: Int.positive(),
  hours: Int.positive(),
  from: UnixS,
  to: UnixS,
  generatedAt: UnixS,
  sources: z.object({ phoenix: SourceState, hyperliquid: SourceState }),
  counts: z.object({ paired: Int.nonnegative(), pending: Int.nonnegative() }),
  prints: z.array(
    z.object({
      boundary: UnixS,
      status: z.enum(["paired", "pending"]),
      reason: Pending.exactOptional(),
      phoenix: PrintLeg,
      hyperliquid: PrintLeg,
      spreadWadPerHour: WadString.nullable(),
    }),
  ),
});

// Each schema and its server type are assignable both ways: a field added to one and not the
// other fails the typecheck.
type S = z.infer<typeof SpreadsSnapshotSchema>;
type P = z.infer<typeof SpreadPrintsSchema>;
export const _schemasMatchModel: [
  (s: SpreadsSnapshot) => S,
  (s: S) => SpreadsSnapshot,
  (p: SpreadPrintsBody) => P,
  (p: P) => SpreadPrintsBody,
] = [(s) => s, (s) => s, (p) => p, (p) => p];

export const parseSpreads = (raw: unknown): SpreadsSnapshot =>
  SpreadsSnapshotSchema.parse(raw) as SpreadsSnapshot;
export const parseSpreadPrints = (raw: unknown): SpreadPrintsBody =>
  SpreadPrintsSchema.parse(raw) as SpreadPrintsBody;
