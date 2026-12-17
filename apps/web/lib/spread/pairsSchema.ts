/**
 * Zod schema of `/api/pairs` for the browser (engineering-rules §4), kept in step with
 * `PairsBody` by the compile-time check below. zod only: safe for a client module.
 */

import { z } from "zod";
import type { PairsBody } from "./cg";

const UnixS = z.number().int().nonnegative();
const WadString = z.string().regex(/^-?\d+$/);
const Decimal = z.string().regex(/^-?\d+(\.\d+)?$/);
const Venue = z.enum(["phoenix", "binance", "bybit", "okx", "hyperliquid", "pacifica", "backpack"]);

const Leg = z.object({
  venue: Venue,
  name: z.string(),
  ticker: z.string(),
  rateKind: z.enum(["settled", "in_progress"]),
  nativePct: Decimal,
  interval: z.object({
    minutes: z.number().int().positive(),
    origin: z.enum(["live", "table", "hourly", "assumed"]),
    verified: z.boolean(),
    note: z.string(),
    readAt: UnixS.exactOptional(),
    checked: z.string().exactOptional(),
  }),
  unit: z.literal("wad_fraction_per_hour"),
  perHourWad: WadString,
  annualWad: WadString,
  oiUsd: Decimal.nullable(),
  oiSides: z.enum(["one", "half_native", "unchecked"]),
  volumeUsd: Decimal.nullable(),
  basisPct: Decimal.nullable(),
  price: z.string().nullable(),
  asOf: UnixS,
});

export const PairsSchema = z.object({
  attribution: z.literal("Data by CoinGecko API"),
  source: z.literal("coingecko-derivatives"),
  generatedAt: UnixS,
  coingecko: z.object({
    ok: z.boolean(),
    snapshotAt: UnixS.nullable(),
    fetchedAt: UnixS.nullable(),
    stale: z.boolean(),
    staleReason: z.string().exactOptional(),
  }),
  assets: z.array(
    z.object({
      symbol: z.string(),
      coinId: z.string(),
      spot: z.object({ usd: Decimal, change24hPct: Decimal.nullable(), at: UnixS }).nullable(),
      legs: z.array(Leg),
      missing: z.array(
        z.object({
          venue: Venue,
          name: z.string(),
          status: z.enum(["not_quoted", "invalid"]),
          error: z.string().exactOptional(),
        }),
      ),
    }),
  ),
});

type P = z.infer<typeof PairsSchema>;
export const _pairsSchemaMatches: [(b: PairsBody) => P, (p: P) => PairsBody] = [(b) => b, (p) => p];

export const parsePairs = (raw: unknown): PairsBody => PairsSchema.parse(raw) as PairsBody;
