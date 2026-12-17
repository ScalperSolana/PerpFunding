/**
 * Zod schema of the app's `/api/venues` body, so the browser validates what it receives like any
 * other external response (engineering-rules §4), as `@funding/feed-client`'s schema does for
 * `/api/funding`. It mirrors `VenuesSnapshot` in model.ts; a compile-time check below keeps the
 * two in step. zod only: safe to import from a client module.
 */

import { z } from "zod";
import type { VenuesSnapshot } from "./model";

const Int = z.number().int();
const UnixS = Int.nonnegative();
const WadString = z.string().regex(/^-?\d+$/);
/** A display decimal as `displayDecimal` writes it, or a CoinGecko price string. */
const Decimal = z.string().regex(/^-?\d+(\.\d+)?$/);

const VenueId = z.enum(["binance", "bybit", "okx", "hyperliquid", "pacifica", "backpack"]);

const Interval = z.object({
  minutes: Int.positive(),
  origin: z.enum(["live", "table", "hourly", "assumed"]),
  verified: z.boolean(),
  note: z.string(),
  readAt: UnixS.exactOptional(),
  checked: z.string().exactOptional(),
});

const Base = { venue: VenueId, name: z.string(), ticker: z.string() };

const VenueRow = z.discriminatedUnion("status", [
  z.object({
    ...Base,
    status: z.literal("quoted"),
    rateKind: z.enum(["settled", "in_progress"]),
    nativePct: Decimal,
    interval: Interval,
    perHourWad: WadString,
    annualWad: WadString,
    gapPerHourWad: WadString.nullable(),
    gapAnnualWad: WadString.nullable(),
    oiUsd: Decimal.nullable(),
    oiSides: z.enum(["one", "half_native", "unchecked"]),
    basisPct: Decimal.nullable(),
    price: z.string().nullable(),
    asOf: UnixS,
  }),
  z.object({ ...Base, status: z.literal("not_quoted") }),
  z.object({ ...Base, status: z.literal("invalid"), error: z.string() }),
  z.object({ ...Base, status: z.literal("no_data") }),
]);

const PhoenixRow = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    source: z.literal("phoenix-external"),
    boundary: UnixS,
    pct: z.string(),
    perHourWad: WadString,
    annualWad: WadString,
    fetchedAt: UnixS,
    staleReason: z.string().exactOptional(),
  }),
  z.object({ ok: z.literal(false), source: z.literal("phoenix-external"), error: z.string() }),
]);

const MarketTable = z.object({
  symbol: z.string(),
  coinId: z.string(),
  spot: z.object({ usd: Decimal, change24hPct: Decimal.nullable(), at: UnixS }).nullable(),
  phoenix: PhoenixRow,
  phoenixMarket: z
    .object({
      ticker: z.string(),
      oiUsd: Decimal.nullable(),
      basisPct: Decimal.nullable(),
      asOf: UnixS,
    })
    .nullable(),
  venues: z.array(VenueRow),
});

export const VenuesSnapshotSchema = z.object({
  attribution: z.literal("Data by CoinGecko API"),
  generatedAt: UnixS,
  coingecko: z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      snapshotAt: UnixS.nullable(),
      fetchedAt: UnixS,
      staleReason: z.string().exactOptional(),
      spotStaleReason: z.string().exactOptional(),
      incomplete: z.string().exactOptional(),
    }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]),
  markets: z.array(MarketTable),
});

// The schema and the server's type describe the same body: each is assignable to the other (optional
// fields are exact, as the server never sends `undefined`), so a
// field added to one and not the other fails the typecheck.
type Parsed = z.infer<typeof VenuesSnapshotSchema>;
export const _schemaMatchesModel: [(s: VenuesSnapshot) => Parsed, (p: Parsed) => VenuesSnapshot] = [
  (s) => s,
  (p) => p,
];

/** `/api/venues`'s body, validated. Throws on anything else. */
export function parseVenues(raw: unknown): VenuesSnapshot {
  return VenuesSnapshotSchema.parse(raw) as VenuesSnapshot;
}
