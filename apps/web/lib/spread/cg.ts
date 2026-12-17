/**
 * The body of `/api/pairs` (06 §6.5 "Spread and arbitrage"; founder decision 2026-12-13, Q145 (h)):
 * per asset, every whitelisted venue's funding as CoinGecko's `/derivatives` reports it, Phoenix's
 * CoinGecko row included, normalised to WAD per hour with the venue's interval. Pure: built from
 * the venues cache's raw read (`lib/venues/source.ts` `raw()`), no request of its own.
 *
 * Every rate here is CoinGecko's figure. Phoenix's is the hour in progress (research
 * venues-funding.md §2.3), not the applied print the rest of the app shows; Hyperliquid's is its
 * last settled hour; the others are the interval in progress. Each leg says which.
 */

import {
  DerivativeRow,
  PHOENIX_CG_EXCHANGE_ID,
  VENUES,
  VENUE_MARKETS,
  cgPercentToWad,
  displayDecimal,
  perHourWad,
  resolveInterval,
  type Interval,
  type OiSides,
  type RateKind,
  type SimplePrices,
  type Spot,
} from "../venues/model.ts";
import type { RawCoinGecko } from "../venues/source.ts";
import { COINGECKO_STALE_S, simpleApr } from "./math.ts";

export type LegVenue =
  "phoenix" | "binance" | "bybit" | "okx" | "hyperliquid" | "pacifica" | "backpack";

export interface CgLeg {
  venue: LegVenue;
  name: string;
  ticker: string;
  rateKind: RateKind;
  /** CoinGecko's `funding_rate`, percent per the venue's interval, as a decimal string. */
  nativePct: string;
  interval: Interval;
  unit: "wad_fraction_per_hour";
  perHourWad: string;
  annualWad: string;
  oiUsd: string | null;
  oiSides: OiSides;
  /** CoinGecko's `volume_24h`, USD. */
  volumeUsd: string | null;
  basisPct: string | null;
  price: string | null;
  /** CoinGecko's snapshot time for this row. */
  asOf: number;
}

export interface CgMissing {
  venue: LegVenue;
  name: string;
  status: "not_quoted" | "invalid";
  error?: string;
}

export interface CgAsset {
  symbol: string;
  coinId: string;
  spot: Spot | null;
  legs: CgLeg[];
  missing: CgMissing[];
}

export interface PairsBody {
  attribution: "Data by CoinGecko API";
  source: "coingecko-derivatives";
  generatedAt: number;
  coingecko: {
    ok: boolean;
    snapshotAt: number | null;
    fetchedAt: number | null;
    stale: boolean;
    staleReason?: string;
  };
  assets: CgAsset[];
}

/** Phoenix on CoinGecko: hourly funding, its figure the hour in progress. */
const PHOENIX_VENUE = {
  id: "phoenix" as const,
  name: "Phoenix",
  cgExchangeId: PHOENIX_CG_EXCHANGE_ID,
  rateKind: "in_progress" as const,
  interval: "hourly" as const,
  oiSides: "unchecked" as const,
};

type AnyVenue = typeof PHOENIX_VENUE | (typeof VENUES)[number];

function legOf(
  v: AnyVenue,
  ticker: string,
  coinId: string,
  rows: readonly Record<string, unknown>[],
  raw: RawCoinGecko,
  now: number,
): CgLeg | CgMissing {
  const base = { venue: v.id as LegVenue, name: v.name };
  const matches = rows.filter((r) => r["exchange_id"] === v.cgExchangeId && r["symbol"] === ticker);
  if (matches.length === 0) return { ...base, status: "not_quoted" };
  if (matches.length > 1) {
    return { ...base, status: "invalid", error: `${matches.length} rows for ${ticker}` };
  }
  const p = DerivativeRow.safeParse(matches[0]);
  if (!p.success) return { ...base, status: "invalid", error: p.error.message };
  const row = p.data;
  if (row.coin_id !== coinId) {
    return { ...base, status: "invalid", error: `coin_id ${row.coin_id}, expected ${coinId}` };
  }
  try {
    const interval: Interval =
      v.id === "phoenix"
        ? { minutes: 60, origin: "hourly", verified: true, note: "1 h, Phoenix pays hourly" }
        : resolveInterval(v as (typeof VENUES)[number], ticker, raw.intervals, now);
    const hourly = perHourWad(cgPercentToWad(row.funding_rate), interval.minutes);
    return {
      ...base,
      ticker,
      rateKind: v.rateKind,
      nativePct: displayDecimal(row.funding_rate, 16),
      interval,
      unit: "wad_fraction_per_hour",
      perHourWad: hourly.toString(),
      annualWad: simpleApr(hourly).toString(),
      oiUsd: row.open_interest === null ? null : displayDecimal(row.open_interest, 2),
      oiSides: v.oiSides,
      volumeUsd:
        row.volume_24h === null || row.volume_24h < 0 || row.volume_24h >= 1e15
          ? null
          : displayDecimal(row.volume_24h, 2),
      basisPct: row.basis === null ? null : displayDecimal(row.basis, 6),
      price: row.price,
      asOf: row.last_traded_at,
    };
  } catch (e) {
    return { ...base, status: "invalid", error: (e as Error).message };
  }
}

function spotOf(coinId: string, prices: SimplePrices | null): Spot | null {
  const p = prices?.[coinId];
  if (!p) return null;
  try {
    return {
      usd: displayDecimal(p.usd, 8),
      change24hPct:
        p.usd_24h_change === null || p.usd_24h_change === undefined
          ? null
          : displayDecimal(p.usd_24h_change, 4),
      at: p.last_updated_at,
    };
  } catch {
    return null;
  }
}

export function buildPairsBody(raw: RawCoinGecko, now: number): PairsBody {
  const rows = (raw.rows ?? []) as readonly Record<string, unknown>[];
  const assets: CgAsset[] = VENUE_MARKETS.map((m) => {
    const legs: CgLeg[] = [];
    const missing: CgMissing[] = [];
    const venues: [AnyVenue, string][] = [
      [PHOENIX_VENUE, m.symbol],
      ...VENUES.map((v): [AnyVenue, string] => [v, m.tickers[v.id]]),
    ];
    for (const [v, ticker] of venues) {
      if (raw.rows === null) continue;
      const x = legOf(v, ticker, m.coinId, rows, raw, now);
      if ("status" in x) missing.push(x);
      else legs.push(x);
    }
    return {
      symbol: m.symbol,
      coinId: m.coinId,
      spot: spotOf(m.coinId, raw.prices),
      legs,
      missing,
    };
  });
  return {
    attribution: "Data by CoinGecko API",
    source: "coingecko-derivatives",
    generatedAt: now,
    coingecko: {
      ok: raw.rows !== null,
      snapshotAt: raw.snapshotAt,
      fetchedAt: raw.fetchedAt,
      stale:
        raw.rows === null ||
        raw.staleReason !== undefined ||
        raw.snapshotAt === null ||
        now - raw.snapshotAt > COINGECKO_STALE_S,
      ...(raw.staleReason !== undefined ? { staleReason: raw.staleReason } : {}),
    },
    assets,
  };
}
