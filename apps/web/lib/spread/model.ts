/**
 * Spread markets, S1 (06 §6.5 "Spread markets"; PF-SPREAD-001 §10; Q145): the bodies of
 * `/api/spreads` and `/api/spreads/{asset}/prints`, built from Phoenix's applied prints, Hyperliquid's
 * settled history and the CoinGecko read of the venues cache. Pure: no request, no clock.
 *
 * What each source is for (PF-SPREAD-001 §4.1):
 * - Phoenix leg: Phoenix's published hourly print (`/v1/funding/{symbol}/rates`), the same read as
 *   Markets and Venues, labelled "Phoenix, external". Never CoinGecko's Phoenix row.
 * - Hyperliquid leg: Hyperliquid's own settled `fundingHistory`. Never CoinGecko's figure.
 * - CoinGecko: context (spot, open interest, basis, last price) and the independent cross-check of
 *   the Hyperliquid leg (§4.3). It never sets or replaces a leg.
 *
 * Every rate carries its unit, interval, source, status, boundary, observation and fetch times and
 * a stale flag (§10.2). Rates are WAD decimal strings; display decimals are strings. Nothing here
 * is a quote: no spread market exists on-chain (S2 and S3 are not built).
 */

import type { MarketHistory, PrintJson } from "@funding/feed-client/types";
import {
  HOUR_S,
  SIGN_CONVENTION,
  abs,
  boundaryAt,
  coingeckoStale,
  direction,
  latestPaired,
  legFreshness,
  normalizeSign,
  pairHours,
  simpleApr,
  wadToPctString,
  type Direction,
  type HourPair,
  type LegFreshness,
  type LegPrint,
  type PendingReason,
} from "./math.ts";
import type { HlHistory } from "./source.ts";
import type { OiSides, Spot, VenuesSnapshot } from "../venues/model.ts";

export const SPREAD_ASSETS = ["SOL", "BTC", "ETH"] as const;
export type SpreadAsset = (typeof SPREAD_ASSETS)[number];
export const isSpreadAsset = (s: string): s is SpreadAsset =>
  (SPREAD_ASSETS as readonly string[]).includes(s);

/** Listed and off, with the reason shown (PF-SPREAD-001 §1.3, §8.3). */
export const DISABLED_ASSETS = [
  {
    asset: "HYPE",
    reason: "Off until the Phoenix HYPE perp and its Hyperliquid mapping are verified end to end",
  },
] as const;

export const SPREAD_LABEL = "Phoenix minus Hyperliquid";
export const UNIT = "wad_fraction_per_hour";
export const ATTRIBUTION = "Data by CoinGecko API";
export const marketId = (asset: SpreadAsset) => `spread:${asset}:phoenix-hyperliquid:s1`;

/**
 * CoinGecko's Hyperliquid figure and Hyperliquid's own print agree when they differ by at most
 * 1e10 WAD (0.000001 %/h): CoinGecko's float goes through `toFixed(16)`; Hyperliquid's string is
 * exact. Implementer choice, Q145 (c).
 */
export const CROSS_CHECK_TOLERANCE_WAD = 10n ** 10n;
/** History served by `/prints`, hours: default and bounds. */
export const PRINTS_DEFAULT_HOURS = 168;
export const PRINTS_MAX_HOURS = 720;

// ---------------------------------------------------------------------------------------------
// Bodies

export type VenueKey = "phoenix" | "hyperliquid";

const SOURCES = {
  phoenix: {
    name: "Phoenix",
    source: "phoenix-external",
    sourceNote: "Phoenix, external: the published hourly print, GET /v1/funding/{symbol}/rates",
  },
  hyperliquid: {
    name: "Hyperliquid",
    source: "hyperliquid-funding-history",
    sourceNote: "Hyperliquid, official: settled hourly funding, POST /info fundingHistory",
  },
} as const;

export type RateLeg =
  | {
      ok: true;
      venue: VenueKey;
      name: string;
      source: string;
      sourceNote: string;
      unit: typeof UNIT;
      intervalSeconds: number;
      status: "settled";
      /** The UTC hour the print settles, unix seconds. */
      boundary: number;
      /** The source's own settlement time, unix seconds. */
      observedAt: number;
      /** When this server last read the source, unix seconds. */
      fetchedAt: number;
      rateWadPerHour: string;
      /** The same rate, percent per hour, exact. */
      pctPerHour: string;
      /** × 8,760, simple, not compounded. */
      simpleAnnualWad: string;
      late: boolean;
      freshness: LegFreshness;
      stale: boolean;
      staleReason?: string;
    }
  | {
      ok: false;
      venue: VenueKey;
      name: string;
      source: string;
      sourceNote: string;
      error: string;
      fetchedAt: number;
      stale: true;
    };

export interface SpreadFigure {
  unit: typeof UNIT;
  intervalSeconds: number;
  /** The newest hour with both legs settled. */
  boundary: number;
  rateWadPerHour: string;
  pctPerHour: string;
  simpleAnnualWad: string;
  /** The truth table at this spread; null when it is exactly zero. */
  direction: Direction | null;
  freshness: LegFreshness;
  stale: boolean;
}

export interface Pairing {
  /** The hour the clock expects now: floor(now / 3600) × 3600. */
  expectedBoundary: number;
  /** The newest hour either leg has settled, or null when neither has a print. */
  newestBoundary: number | null;
  status: "paired" | "pending";
  reason?: PendingReason;
}

export interface CrossCheck {
  status: "match" | "diverges" | "no_official_print" | "unavailable";
  /** CoinGecko's Hyperliquid figure, WAD per hour (its interval is hourly). */
  coingeckoWadPerHour: string | null;
  /** CoinGecko's snapshot time for that row. */
  asOf: number | null;
  /** The official print compared with, and its hour. */
  officialWadPerHour: string | null;
  boundary: number | null;
  /** CoinGecko minus official, WAD per hour. */
  differenceWad: string | null;
  toleranceWad: string;
}

export interface MarketContext {
  ticker: string;
  oiUsd: string | null;
  basisPct: string | null;
  price: string | null;
  asOf: number;
  oiSides?: OiSides;
}

export interface SpreadMarket {
  marketId: string;
  asset: SpreadAsset;
  label: typeof SPREAD_LABEL;
  legA: RateLeg;
  legB: RateLeg;
  pairing: Pairing;
  spread: SpreadFigure | null;
  coingecko: {
    spot: Spot | null;
    phoenix: MarketContext | null;
    hyperliquid: MarketContext | null;
    crossCheck: CrossCheck;
  };
}

export interface CoinGeckoStatus {
  attribution: typeof ATTRIBUTION;
  ok: boolean;
  snapshotAt: number | null;
  fetchedAt: number | null;
  stale: boolean;
  staleReason?: string;
  error?: string;
}

export interface SpreadsSnapshot {
  generatedAt: number;
  /** No spread market exists on-chain: nothing here is a quote or a settled spread index. */
  settlement: { status: "not_live"; note: string };
  coingecko: CoinGeckoStatus;
  markets: SpreadMarket[];
  disabled: { asset: string; reason: string }[];
}

export interface PrintLeg {
  rateWadPerHour: string;
  pctPerHour: string;
  observedAt: number;
  late: boolean;
}

export interface SpreadPrintRow {
  boundary: number;
  status: "paired" | "pending";
  reason?: PendingReason;
  phoenix: PrintLeg | null;
  hyperliquid: PrintLeg | null;
  spreadWadPerHour: string | null;
}

export interface SourceState {
  source: string;
  ok: boolean;
  fetchedAt: number;
  stale: boolean;
  staleReason?: string;
  error?: string;
}

export interface SpreadPrintsBody {
  marketId: string;
  asset: SpreadAsset;
  label: typeof SPREAD_LABEL;
  unit: typeof UNIT;
  intervalSeconds: number;
  hours: number;
  from: number;
  to: number;
  generatedAt: number;
  sources: { phoenix: SourceState; hyperliquid: SourceState };
  counts: { paired: number; pending: number };
  /** One row per hour, oldest first; a missing leg is null and the hour pending, never zero. */
  prints: SpreadPrintRow[];
}

export const SETTLEMENT_NOTE =
  "No spread market exists yet: it needs on-chain spread accounts (PF-SPREAD-001 S2 to S3). Every figure here is read from the venues and is indicative.";

// ---------------------------------------------------------------------------------------------
// Building

/** Phoenix's prints as canonical legs. */
export function phoenixLegs(prints: readonly PrintJson[]): LegPrint[] {
  return prints.map((p) => ({
    boundary: p.boundary,
    wad: normalizeSign(BigInt(p.wad), SIGN_CONVENTION.phoenix),
    observedAt: p.ts,
    late: p.late,
  }));
}

function legOf(
  venue: VenueKey,
  last: { boundary: number; observedAt: number; wad: bigint; late: boolean } | undefined,
  fetchedAt: number,
  staleReason: string | undefined,
  error: string | undefined,
  now: number,
): RateLeg {
  const s = SOURCES[venue];
  if (error !== undefined || last === undefined) {
    return {
      ok: false,
      venue,
      ...s,
      error: error ?? "no settled print in the last 31 days",
      fetchedAt,
      stale: true,
    };
  }
  const freshness = legFreshness(last.boundary, now);
  return {
    ok: true,
    venue,
    ...s,
    unit: UNIT,
    intervalSeconds: HOUR_S,
    status: "settled",
    boundary: last.boundary,
    observedAt: last.observedAt,
    fetchedAt,
    rateWadPerHour: last.wad.toString(),
    pctPerHour: wadToPctString(last.wad),
    simpleAnnualWad: simpleApr(last.wad).toString(),
    late: last.late,
    freshness,
    stale: freshness === "stale" || staleReason !== undefined,
    ...(staleReason !== undefined ? { staleReason } : {}),
  };
}

const phoenixPrints = (h: MarketHistory): LegPrint[] => (h.ok ? phoenixLegs(h.prints) : []);
const hlPrints = (h: HlHistory): LegPrint[] => (h.ok ? h.prints : []);

function crossCheck(
  cg: VenuesSnapshot | null,
  asset: SpreadAsset,
  hl: readonly LegPrint[],
): { crossCheck: CrossCheck; context: MarketContext | null } {
  const tolerance = CROSS_CHECK_TOLERANCE_WAD.toString();
  const none = (status: CrossCheck["status"]): CrossCheck => ({
    status,
    coingeckoWadPerHour: null,
    asOf: null,
    officialWadPerHour: null,
    boundary: null,
    differenceWad: null,
    toleranceWad: tolerance,
  });
  const table = cg?.markets.find((m) => m.symbol === asset);
  const row = table?.venues.find((v) => v.venue === "hyperliquid");
  if (!row || row.status !== "quoted" || row.interval.minutes !== 60) {
    return { crossCheck: none("unavailable"), context: null };
  }
  const context: MarketContext = {
    ticker: row.ticker,
    oiUsd: row.oiUsd,
    basisPct: row.basisPct,
    price: row.price,
    asOf: row.asOf,
    oiSides: row.oiSides,
  };
  const cgWad = BigInt(row.perHourWad);
  const byBoundary = new Map<number, LegPrint>();
  for (const p of hl) byBoundary.set(p.boundary, p);
  // CoinGecko's figure is Hyperliquid's last settled print as of its snapshot: the print of the
  // snapshot's hour, or, in the first minutes of an hour, of the hour before.
  const at = boundaryAt(row.asOf);
  const candidates = [byBoundary.get(at), byBoundary.get(at - HOUR_S)].filter(
    (p): p is LegPrint => p !== undefined,
  );
  if (candidates.length === 0) {
    return {
      crossCheck: {
        ...none("no_official_print"),
        coingeckoWadPerHour: cgWad.toString(),
        asOf: row.asOf,
      },
      context,
    };
  }
  const match = candidates.find((p) => abs(cgWad - p.wad) <= CROSS_CHECK_TOLERANCE_WAD);
  const ref = match ?? candidates[0]!;
  return {
    crossCheck: {
      status: match ? "match" : "diverges",
      coingeckoWadPerHour: cgWad.toString(),
      asOf: row.asOf,
      officialWadPerHour: ref.wad.toString(),
      boundary: ref.boundary,
      differenceWad: (cgWad - ref.wad).toString(),
      toleranceWad: tolerance,
    },
    context,
  };
}

function phoenixContext(cg: VenuesSnapshot | null, asset: SpreadAsset): MarketContext | null {
  const pm = cg?.markets.find((m) => m.symbol === asset)?.phoenixMarket;
  return pm
    ? { ticker: pm.ticker, oiUsd: pm.oiUsd, basisPct: pm.basisPct, price: null, asOf: pm.asOf }
    : null;
}

export function coingeckoStatus(cg: VenuesSnapshot | null, now: number): CoinGeckoStatus {
  if (cg === null) {
    return {
      attribution: ATTRIBUTION,
      ok: false,
      snapshotAt: null,
      fetchedAt: null,
      stale: true,
      error: "CoinGecko has not been read yet",
    };
  }
  if (!cg.coingecko.ok) {
    return {
      attribution: ATTRIBUTION,
      ok: false,
      snapshotAt: null,
      fetchedAt: null,
      stale: true,
      error: cg.coingecko.error,
    };
  }
  const c = cg.coingecko;
  return {
    attribution: ATTRIBUTION,
    ok: true,
    snapshotAt: c.snapshotAt,
    fetchedAt: c.fetchedAt,
    stale: c.staleReason !== undefined || coingeckoStale(c.snapshotAt, now),
    ...(c.staleReason !== undefined ? { staleReason: c.staleReason } : {}),
  };
}

/** One asset's spread market view. */
export function buildSpreadMarket(
  asset: SpreadAsset,
  phoenix: MarketHistory,
  hl: HlHistory,
  cg: VenuesSnapshot | null,
  now: number,
): SpreadMarket {
  const pp = phoenixPrints(phoenix);
  const hp = hlPrints(hl);
  const pLast = pp.at(-1);
  const hLast = hp.at(-1);
  const legA = legOf(
    "phoenix",
    pLast,
    phoenix.fetchedAt,
    phoenix.ok ? phoenix.staleReason : undefined,
    phoenix.ok ? undefined : phoenix.error,
    now,
  );
  const legB = legOf(
    "hyperliquid",
    hLast,
    hl.fetchedAt,
    hl.ok ? hl.staleReason : undefined,
    hl.ok ? undefined : hl.error,
    now,
  );

  const expected = boundaryAt(now);
  const newest = Math.max(pLast?.boundary ?? -1, hLast?.boundary ?? -1);
  let pairing: Pairing;
  let spread: SpreadFigure | null = null;
  if (newest < 0) {
    pairing = {
      expectedBoundary: expected,
      newestBoundary: null,
      status: "pending",
      reason: "both_missing",
    };
  } else {
    // The last 48 hours are enough to find the newest pair and the state of the newest hour.
    const from = Math.min(newest, expected) - 47 * HOUR_S;
    const pairs = pairHours(pp, hp, from, Math.max(newest, expected));
    const head = pairs.find((x) => x.boundary === newest)!;
    pairing = {
      expectedBoundary: expected,
      newestBoundary: newest,
      status: head.status,
      ...(head.status === "pending" ? { reason: head.reason } : {}),
    };
    const lp = latestPaired(pairs);
    if (lp) {
      const freshness = legFreshness(lp.boundary, now);
      spread = {
        unit: UNIT,
        intervalSeconds: HOUR_S,
        boundary: lp.boundary,
        rateWadPerHour: lp.spread.toString(),
        pctPerHour: wadToPctString(lp.spread),
        simpleAnnualWad: simpleApr(lp.spread).toString(),
        direction: direction(lp.spread),
        freshness,
        stale: freshness === "stale" || legA.stale || legB.stale,
      };
    }
  }
  const cc = crossCheck(cg, asset, hp);
  return {
    marketId: marketId(asset),
    asset,
    label: SPREAD_LABEL,
    legA,
    legB,
    pairing,
    spread,
    coingecko: {
      spot: cg?.markets.find((m) => m.symbol === asset)?.spot ?? null,
      phoenix: phoenixContext(cg, asset),
      hyperliquid: cc.context,
      crossCheck: cc.crossCheck,
    },
  };
}

export function buildSpreadsSnapshot(
  inputs: readonly { asset: SpreadAsset; phoenix: MarketHistory; hl: HlHistory }[],
  cg: VenuesSnapshot | null,
  now: number,
): SpreadsSnapshot {
  return {
    generatedAt: now,
    settlement: { status: "not_live", note: SETTLEMENT_NOTE },
    coingecko: coingeckoStatus(cg, now),
    markets: inputs.map((x) => buildSpreadMarket(x.asset, x.phoenix, x.hl, cg, now)),
    disabled: DISABLED_ASSETS.map((d) => ({ asset: d.asset, reason: d.reason })),
  };
}

/** `hours` from a query string: an integer from 1 to 720, else the default 168. */
export function parseHours(raw: string | null): number {
  if (raw === null || !/^\d{1,4}$/.test(raw)) return PRINTS_DEFAULT_HOURS;
  const n = Number(raw);
  return Math.min(PRINTS_MAX_HOURS, Math.max(1, n));
}

const printLeg = (p: LegPrint | null): PrintLeg | null =>
  p === null
    ? null
    : {
        rateWadPerHour: p.wad.toString(),
        pctPerHour: wadToPctString(p.wad),
        observedAt: p.observedAt,
        late: p.late,
      };

function sourceState(
  source: string,
  ok: boolean,
  fetchedAt: number,
  staleReason: string | undefined,
  error: string | undefined,
  lastBoundary: number | null,
  now: number,
): SourceState {
  return {
    source,
    ok,
    fetchedAt,
    stale: !ok || staleReason !== undefined || legFreshness(lastBoundary, now) === "stale",
    ...(staleReason !== undefined ? { staleReason } : {}),
    ...(error !== undefined ? { error } : {}),
  };
}

/** The last `hours` UTC hours to the current one, each paired or pending. */
export function buildPrints(
  asset: SpreadAsset,
  phoenix: MarketHistory,
  hl: HlHistory,
  hours: number,
  now: number,
): SpreadPrintsBody {
  const to = boundaryAt(now);
  const from = to - (hours - 1) * HOUR_S;
  const pp = phoenixPrints(phoenix);
  const hp = hlPrints(hl);
  const rows: HourPair[] = pairHours(pp, hp, from, to);
  const prints: SpreadPrintRow[] = rows.map((r) => ({
    boundary: r.boundary,
    status: r.status,
    ...(r.status === "pending" ? { reason: r.reason } : {}),
    phoenix: printLeg(r.phoenix),
    hyperliquid: printLeg(r.hyperliquid),
    spreadWadPerHour: r.status === "paired" ? r.spread.toString() : null,
  }));
  const paired = prints.filter((p) => p.status === "paired").length;
  return {
    marketId: marketId(asset),
    asset,
    label: SPREAD_LABEL,
    unit: UNIT,
    intervalSeconds: HOUR_S,
    hours,
    from,
    to,
    generatedAt: now,
    sources: {
      phoenix: sourceState(
        SOURCES.phoenix.source,
        phoenix.ok,
        phoenix.fetchedAt,
        phoenix.ok ? phoenix.staleReason : undefined,
        phoenix.ok ? undefined : phoenix.error,
        pp.at(-1)?.boundary ?? null,
        now,
      ),
      hyperliquid: sourceState(
        SOURCES.hyperliquid.source,
        hl.ok,
        hl.fetchedAt,
        hl.ok ? hl.staleReason : undefined,
        hl.ok ? undefined : hl.error,
        hp.at(-1)?.boundary ?? null,
        now,
      ),
    },
    counts: { paired, pending: prints.length - paired },
    prints,
  };
}
