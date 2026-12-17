/**
 * "Funding across venues": Phoenix's applied hourly print next to other perp venues' funding from
 * CoinGecko, every rate normalised to a fraction of notional per hour (06 §6.5 shows percent per
 * hour). Pure: no request, no clock, no cache. `lib/server/venues.ts` fetches and caches.
 *
 * Specified in 06 §6.5 "Funding across venues". The facts this module relies on are in
 * docs/coingecko-venues-research.md (read 2026-12-11; each marked there as checked against the
 * venue's own API, or not):
 * - CoinGecko `/derivatives`: `funding_rate` is percent per the venue's own funding interval; the
 *   interval is not returned. Hyperliquid's figure is its last settled hourly print; Binance,
 *   Bybit, OKX, Pacifica and Backpack give the rate of the interval in progress (OKX checked
 *   2026-12-11 19:45 UTC: CoinGecko tracks OKX's `fundingRate` of the current period, not
 *   `settFundingRate`). So each venue figure is tagged "settled" or "in progress". Founder
 *   decision Q143: shown, tagged; PerpFunding's own Phoenix number stays applied prints only.
 * - Phoenix's rate is NEVER read from CoinGecko's Phoenix row (that is Phoenix's hour in progress).
 *   It is the last applied print from Phoenix's `/rates` route, the same read as the rest of the
 *   app. CoinGecko's Phoenix row gives its open interest and basis only.
 * - `open_interest` is USD as CoinGecko reports it; for Binance and Bybit it equals one side of
 *   the book; for Hyperliquid it is half of Hyperliquid's own `openInterest × mark`, which is one
 *   side only if Hyperliquid's figure counts both (not checked). Label it "OI (CoinGecko, USD)".
 * - `basis` is percent, (index − last) / last × 100: positive means the perp trades BELOW its
 *   index, the opposite of the usual "premium".
 * - `last_traded_at` is in practice CoinGecko's snapshot time, about every 5 minutes.
 *
 * Numbers. Rates are `bigint` WAD (1e18 = 100 %) from the boundary on (engineering-rules §4).
 * CoinGecko sends float64 JSON numbers; each is turned into a decimal string with
 * `toFixed(16)` (16 decimals of a percent, 1e-18 of notional: the WAD unit) and converted exactly.
 * That is the only float in the path. Prices, OI and basis are display values: decimal strings,
 * never used in arithmetic.
 */

import { z } from "zod";
import { percentToWad } from "@funding/quant/source";
import { simpleAnnual } from "@funding/feed-client/format";
import type { MarketFunding } from "@funding/feed-client/types";

// ---------------------------------------------------------------------------------------------
// Venues and the symbol whitelist (06 §6.5 "Funding across venues")

export type VenueId = "binance" | "bybit" | "okx" | "hyperliquid" | "pacifica" | "backpack";

/** What CoinGecko's `funding_rate` is at that venue (research/venues-funding.md §2.3). */
export type RateKind = "settled" | "in_progress";

/** Where the venue's funding interval comes from. */
export type IntervalSource = "binance" | "bybit" | "okx" | "hourly";

export type OiSides = "one" | "half_native" | "unchecked";

export interface VenueConfig {
  id: VenueId;
  name: string;
  /** CoinGecko's `exchange_id`. */
  cgExchangeId: string;
  rateKind: RateKind;
  interval: IntervalSource;
  /**
   * How CoinGecko's OI compares with the venue's own figure: "one" side of the book (Binance,
   * Bybit: checked against the venue's API on 2026-12-11), "half_native" (Hyperliquid: half of
   * its own `openInterest × mark`, whose own definition is not checked), or "unchecked".
   */
  oiSides: OiSides;
}

export const VENUES: readonly VenueConfig[] = [
  {
    id: "binance",
    name: "Binance",
    cgExchangeId: "binance_futures",
    rateKind: "in_progress",
    interval: "binance",
    oiSides: "one",
  },
  {
    id: "bybit",
    name: "Bybit",
    cgExchangeId: "bybit",
    rateKind: "in_progress",
    interval: "bybit",
    oiSides: "one",
  },
  {
    id: "okx",
    name: "OKX",
    cgExchangeId: "okex_swap",
    rateKind: "in_progress",
    interval: "okx",
    oiSides: "unchecked",
  },
  {
    id: "hyperliquid",
    name: "Hyperliquid",
    cgExchangeId: "hyperliquid",
    rateKind: "settled",
    interval: "hourly",
    oiSides: "half_native",
  },
  {
    id: "pacifica",
    name: "Pacifica",
    cgExchangeId: "pacifica",
    rateKind: "in_progress",
    interval: "hourly",
    oiSides: "unchecked",
  },
  {
    id: "backpack",
    name: "Backpack",
    cgExchangeId: "backpack-futures",
    rateKind: "in_progress",
    interval: "hourly",
    oiSides: "unchecked",
  },
];

export interface VenueMarket {
  /** Phoenix API symbol, as in `config/markets.ts`. */
  symbol: string;
  /** CoinGecko coin id, for `/derivatives?coin_ids=` and `/simple/price?ids=`. */
  coinId: string;
  /** The one ticker per venue that is compared (each venue lists several per market). */
  tickers: Record<VenueId, string>;
}

export const VENUE_MARKETS: readonly VenueMarket[] = [
  {
    symbol: "SOL",
    coinId: "solana",
    tickers: {
      binance: "SOLUSDT",
      bybit: "SOLUSDT",
      okx: "SOL-USDT-SWAP",
      hyperliquid: "SOL-USD",
      pacifica: "SOL-PERP_USDC",
      backpack: "SOL_USDC_PERP",
    },
  },
  {
    symbol: "BTC",
    coinId: "bitcoin",
    tickers: {
      binance: "BTCUSDT",
      bybit: "BTCUSDT",
      okx: "BTC-USDT-SWAP",
      hyperliquid: "BTC-USD",
      pacifica: "BTC-PERP_USDC",
      backpack: "BTC_USDC_PERP",
    },
  },
  {
    symbol: "ETH",
    coinId: "ethereum",
    tickers: {
      binance: "ETHUSDT",
      bybit: "ETHUSDT",
      okx: "ETH-USDT-SWAP",
      hyperliquid: "ETH-USD",
      pacifica: "ETH-PERP_USDC",
      backpack: "ETH_USDC_PERP",
    },
  },
  {
    symbol: "HYPE",
    coinId: "hyperliquid",
    tickers: {
      binance: "HYPEUSDT",
      bybit: "HYPEUSDT",
      okx: "HYPE-USDT-SWAP",
      hyperliquid: "HYPE-USD",
      pacifica: "HYPE-PERP_USDC",
      backpack: "HYPE_USDC_PERP",
    },
  },
];

/**
 * CoinGecko's `exchange_id` for Phoenix. Its rows ride in the same `/derivatives` call; only their
 * open interest and basis are used, NEVER their `funding_rate` (Phoenix's hour in progress).
 */
export const PHOENIX_CG_EXCHANGE_ID = "phoenix";

// ---------------------------------------------------------------------------------------------
// CoinGecko requests

export const COINGECKO_API = "https://pro-api.coingecko.com/api/v3";
/** CoinGecko's header for a paid key. The key itself comes from `COINGECKO_API_KEY`. */
export const COINGECKO_KEY_HEADER = "x-cg-pro-api-key";

/** The free Demo plan's host and header, for `COINGECKO_BASE_URL` and `COINGECKO_KEY_HEADER`. */
export const COINGECKO_DEMO_API = "https://api.coingecko.com/api/v3";
export const COINGECKO_DEMO_KEY_HEADER = "x-cg-demo-api-key";
const KEY_HEADERS = [COINGECKO_KEY_HEADER, COINGECKO_DEMO_KEY_HEADER] as const;

/** Where CoinGecko is called and which header carries the key. */
export interface CoinGeckoApi {
  /** Base URL without a trailing slash, e.g. `https://pro-api.coingecko.com/api/v3`. */
  base: string;
  keyHeader: (typeof KEY_HEADERS)[number];
}

export const PRO_API: CoinGeckoApi = { base: COINGECKO_API, keyHeader: COINGECKO_KEY_HEADER };

/**
 * The API settings from the server's environment: `COINGECKO_BASE_URL` (an https URL, default
 * the Pro host) and `COINGECKO_KEY_HEADER` (`x-cg-pro-api-key`, the default, or
 * `x-cg-demo-api-key`). Unset or blank means the default; anything else is refused, so a typo
 * cannot send the key to another host or in another header. Pure: the caller passes the env.
 */
export function coingeckoApi(env: Readonly<Record<string, string | undefined>>): CoinGeckoApi {
  const rawBase = env.COINGECKO_BASE_URL?.trim() || COINGECKO_API;
  let url: URL;
  try {
    url = new URL(rawBase);
  } catch {
    throw new Error("COINGECKO_BASE_URL is not a URL");
  }
  if (url.protocol !== "https:" || url.search !== "" || url.hash !== "" || url.username !== "") {
    throw new Error("COINGECKO_BASE_URL must be a plain https URL");
  }
  const rawHeader = (env.COINGECKO_KEY_HEADER?.trim() || COINGECKO_KEY_HEADER).toLowerCase();
  const keyHeader = KEY_HEADERS.find((h) => h === rawHeader);
  if (keyHeader === undefined) {
    throw new Error(`COINGECKO_KEY_HEADER must be one of ${KEY_HEADERS.join(", ")}`);
  }
  return { base: url.href.replace(/\/+$/, ""), keyHeader };
}

/**
 * The one `/derivatives` call: every whitelisted venue and coin, perpetuals only, one page.
 * Phoenix is in the filter for its open interest and basis only (no extra request).
 * Never `/derivatives/exchanges/{id}` tickers: that route rounds `funding_rate` to 3 dp.
 */
/** One page of `/derivatives`, CoinGecko's maximum; about 52 rows match today. */
export const DERIVATIVES_PER_PAGE = 250;

export function derivativesUrl(base: string = COINGECKO_API): string {
  const p = new URLSearchParams({
    coin_ids: VENUE_MARKETS.map((m) => m.coinId).join(","),
    exchange_ids: [...VENUES.map((v) => v.cgExchangeId), PHOENIX_CG_EXCHANGE_ID].join(","),
    contract_type: "perpetual",
    per_page: String(DERIVATIVES_PER_PAGE),
  });
  return `${base}/derivatives?${p}`;
}

/** The one `/simple/price` call: USD spot, 24 h change and update time for every market. */
export function simplePriceUrl(base: string = COINGECKO_API): string {
  const p = new URLSearchParams({
    ids: VENUE_MARKETS.map((m) => m.coinId).join(","),
    vs_currencies: "usd",
    include_24hr_change: "true",
    include_last_updated_at: "true",
    precision: "full",
  });
  return `${base}/simple/price?${p}`;
}

// ---------------------------------------------------------------------------------------------
// Validation at the boundary (engineering-rules §4)

// zod 4 rejects NaN and ±Infinity for z.number().
const Finite = z.number();
const UnixS = z.number().int().positive();

/**
 * The whole `/derivatives` body is checked only loosely: a list of objects. A row's keys may be
 * anything (a null `symbol` on a ticker this module never uses must not take the table down);
 * rows are matched on them by strict equality, and a whitelisted row is then checked strictly.
 */
const DerivativesBody = z.array(
  z.looseObject({ exchange_id: z.unknown(), symbol: z.unknown(), contract_type: z.unknown() }),
);

/**
 * Display bounds of CoinGecko's figures. `displayDecimal` refuses |x| ≥ 1e15, so a row outside
 * these bounds is `invalid` rather than an error for every market. Basis is a percent; ±1e6 %
 * is far past anything a perp shows. OI is USD and never negative. A spot price out of range
 * leaves that coin's spot empty (`spotOf`), not every coin's.
 */
const Basis = Finite.min(-1e6).max(1e6);
const OpenInterest = Finite.nonnegative().lt(1e15);

export const DerivativeRow = z.object({
  exchange_id: z.string(),
  symbol: z.string(),
  coin_id: z.string().nullable(),
  contract_type: z.literal("perpetual"),
  price: z.string().nullable(),
  index: Finite.nullable(),
  basis: Basis.nullable(),
  funding_rate: Finite,
  open_interest: OpenInterest.nullable(),
  volume_24h: Finite.nullable(),
  last_traded_at: UnixS,
});
export type DerivativeRow = z.infer<typeof DerivativeRow>;

/** A `/derivatives` row as received: validated loosely, strict validation happens per use. */
export type RawRow = z.infer<typeof DerivativesBody>[number];

export function parseDerivatives(raw: unknown): RawRow[] {
  const r = DerivativesBody.safeParse(raw);
  if (!r.success) throw new Error(`CoinGecko /derivatives: invalid body: ${r.error.message}`);
  return r.data;
}

const SimplePriceBody = z.record(
  z.string(),
  z.object({
    usd: Finite,
    usd_24h_change: Finite.nullable().optional(),
    last_updated_at: UnixS,
  }),
);
export type SimplePrices = z.infer<typeof SimplePriceBody>;

export function parseSimplePrice(raw: unknown): SimplePrices {
  const r = SimplePriceBody.safeParse(raw);
  if (!r.success) throw new Error(`CoinGecko /simple/price: invalid body: ${r.error.message}`);
  return r.data;
}

// ---------------------------------------------------------------------------------------------
// Funding intervals: per symbol, not per venue (research/venues-funding.md §2.2)

/** Where a venue's interval for one symbol comes from. */
export type IntervalOrigin =
  /** Read from the venue's own API by this server. */
  | "live"
  /** The committed table of intervals checked on `KNOWN_INTERVALS_CHECKED` (`KNOWN_INTERVALS`). */
  | "table"
  /** A venue that pays every hour on every symbol (Hyperliquid, Pacifica, Backpack). */
  | "hourly"
  /** Neither read nor in the table: 8 h assumed, not compared with Phoenix. */
  | "assumed";

/** A venue's funding interval for one symbol, in minutes, as read, from the table or assumed. */
export interface Interval {
  minutes: number;
  origin: IntervalOrigin;
  /**
   * False only when `origin` is "assumed": the row's per-hour rate then rests on a guess, so it
   * has no gap, no badge and is not used for the widest gap or the default market.
   */
  verified: boolean;
  /** Plain words for the screen: where the interval comes from. */
  note: string;
  /** When it was read from the venue's API, unix seconds. */
  readAt?: number;
  /** For `origin` "table": the day the table was checked, e.g. "11 Dec 2026". */
  checked?: string;
}

/** A live read is refreshed before this age (lib/server/venues); an older one says so. */
export const INTERVAL_MAX_AGE_S = 6 * 3600;
/** The interval assumed when it was neither read nor in the table: 8 h, flagged unverified. */
export const DEFAULT_INTERVAL_MIN = 480;

/**
 * The last-known intervals of the whitelisted tickers whose venue may refuse this server
 * (Binance answers HTTP 451 and Bybit 403 to a US-hosted server), as read from each venue's API on
 * 2026-12-11 (docs/coingecko-venues-research.md §3; the fixtures in test/fixtures/venues/).
 * Used only when the live read is missing. OKX has no entry: it answers from the deploy host, and a
 * contract's interval there changes by announcement.
 */
export const KNOWN_INTERVALS: {
  readonly binance: Readonly<Record<string, number>>;
  readonly bybit: Readonly<Record<string, number>>;
} = {
  binance: { SOLUSDT: 480, BTCUSDT: 480, ETHUSDT: 480, HYPEUSDT: 240 },
  bybit: { SOLUSDT: 480, BTCUSDT: 480, ETHUSDT: 480, HYPEUSDT: 480 },
};
/** The day `KNOWN_INTERVALS` was checked against the venues' APIs. */
export const KNOWN_INTERVALS_CHECKED = "11 Dec 2026";

const Minutes = z
  .number()
  .int()
  .positive()
  .max(7 * 24 * 60);

const BinanceInterval = z
  .number()
  .int()
  .positive()
  .max(7 * 24);

/**
 * Binance `GET /fapi/v1/fundingInfo`: symbol → interval in minutes. Binance lists adjusted symbols
 * only (about 840). The list must be an array of objects with a `symbol`; an entry whose
 * `fundingIntervalHours` is not a whole number of hours up to a week is left out, so that one odd
 * entry cannot drop every other symbol's interval. A symbol left out uses the table, else 8 h
 * assumed.
 */
export function parseBinanceFundingInfo(raw: unknown): Map<string, number> {
  const r = z.array(z.looseObject({ symbol: z.string() })).safeParse(raw);
  if (!r.success) throw new Error(`Binance fundingInfo: invalid body: ${r.error.message}`);
  const out = new Map<string, number>();
  for (const x of r.data) {
    const h = BinanceInterval.safeParse(x["fundingIntervalHours"]);
    if (h.success) out.set(x.symbol, h.data * 60);
  }
  return out;
}

/** Bybit `GET /v5/market/instruments-info?category=linear&symbol=`: `fundingInterval` minutes. */
export function parseBybitInstrument(raw: unknown, symbol: string): number {
  const r = z
    .looseObject({
      retCode: z.literal(0),
      result: z.looseObject({
        list: z.array(z.looseObject({ symbol: z.string(), fundingInterval: Minutes })),
      }),
    })
    .safeParse(raw);
  if (!r.success) throw new Error(`Bybit ${symbol}: invalid body: ${r.error.message}`);
  const row = r.data.result.list.find((x) => x.symbol === symbol);
  if (!row) throw new Error(`Bybit ${symbol}: symbol not listed`);
  return row.fundingInterval;
}

const MsString = z.string().regex(/^\d+$/);

/**
 * OKX `GET /api/v5/public/funding-rate?instId=`: the length of the period in progress,
 * `fundingTime − prevFundingTime`, in minutes. CoinGecko's OKX figure is that period's
 * `fundingRate`, which settles at `fundingTime`; when OKX changes a contract's interval the next
 * period (`nextFundingTime − fundingTime`) differs for one period. Without `prevFundingTime` the
 * next period's length is used.
 */
export function parseOkxFundingRate(raw: unknown, instId: string): number {
  const r = z
    .looseObject({
      code: z.literal("0"),
      data: z.array(
        z.looseObject({
          instId: z.string(),
          fundingTime: MsString,
          nextFundingTime: MsString,
          prevFundingTime: MsString.optional(),
        }),
      ),
    })
    .safeParse(raw);
  if (!r.success) throw new Error(`OKX ${instId}: invalid body: ${r.error.message}`);
  const row = r.data.data.find((x) => x.instId === instId);
  if (!row) throw new Error(`OKX ${instId}: not listed`);
  const ms =
    row.prevFundingTime !== undefined
      ? BigInt(row.fundingTime) - BigInt(row.prevFundingTime)
      : BigInt(row.nextFundingTime) - BigInt(row.fundingTime);
  if (ms <= 0n || ms % 60_000n !== 0n) throw new Error(`OKX ${instId}: odd interval ${ms} ms`);
  return Minutes.parse(Number(ms / 60_000n));
}

/** One venue's interval reads: symbol → minutes, with the time of the read. */
export interface IntervalRead {
  minutes: number;
  readAt: number;
}

/** Interval reads by venue, keyed by the venue's own ticker. Absent: never read. */
export interface IntervalTable {
  /** Binance's list is read whole: a symbol missing from it is not "unread". */
  binance?: { readAt: number; bySymbol: ReadonlyMap<string, number> };
  bybit: ReadonlyMap<string, IntervalRead>;
  okx: ReadonlyMap<string, IntervalRead>;
}

const hours = (m: number) => (m % 60 === 0 ? `${m / 60} h` : `${m} min`);

/**
 * The interval to use for `venue`'s `ticker` at time `now`: the live read, else the committed
 * table (`known`), else 8 h assumed and flagged. Never throws, never guesses silently.
 */
export function resolveInterval(
  venue: VenueConfig,
  ticker: string,
  table: IntervalTable,
  now: number,
  known: typeof KNOWN_INTERVALS = KNOWN_INTERVALS,
): Interval {
  const fallback = (why: string): Interval => {
    const m =
      venue.interval === "binance" || venue.interval === "bybit"
        ? known[venue.interval][ticker]
        : undefined;
    if (m !== undefined) {
      return {
        minutes: m,
        origin: "table",
        verified: true,
        checked: KNOWN_INTERVALS_CHECKED,
        note: `${hours(m)}, from ${venue.name}'s published schedule checked ${KNOWN_INTERVALS_CHECKED} (${why})`,
      };
    }
    return {
      minutes: DEFAULT_INTERVAL_MIN,
      origin: "assumed",
      verified: false,
      note: `8 h assumed, unverified (${why})`,
    };
  };
  const read = (who: string, r: IntervalRead): Interval => ({
    minutes: r.minutes,
    origin: "live",
    verified: true,
    note:
      now - r.readAt <= INTERVAL_MAX_AGE_S
        ? `${hours(r.minutes)}, from ${who}`
        : `${hours(r.minutes)}, from ${who}, last read over 6 h ago`,
    readAt: r.readAt,
  });
  switch (venue.interval) {
    case "hourly":
      return {
        minutes: 60,
        origin: "hourly",
        verified: true,
        note: `1 h, ${venue.name} pays hourly`,
      };
    case "binance": {
      const b = table.binance;
      if (!b) return fallback("Binance fundingInfo not read");
      const m = b.bySymbol.get(ticker);
      if (m === undefined) return fallback(`no valid ${ticker} entry in Binance fundingInfo`);
      return read("Binance fundingInfo", { minutes: m, readAt: b.readAt });
    }
    case "bybit": {
      const r = table.bybit.get(ticker);
      return r ? read("Bybit instruments-info", r) : fallback("Bybit instruments-info not read");
    }
    case "okx": {
      const r = table.okx.get(ticker);
      return r ? read("OKX funding-rate", r) : fallback("OKX not reachable");
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Normalisation

/**
 * CoinGecko's `funding_rate` (percent per interval, a float64) as WAD per interval. `toFixed(16)`
 * keeps 16 decimals of a percent, which is the WAD unit, rounded to nearest. Rejects a rate of
 * 100 % or more per interval, which no venue allows.
 */
export function cgPercentToWad(x: number): bigint {
  if (!Number.isFinite(x) || Math.abs(x) >= 100) throw new Error(`funding_rate out of range: ${x}`);
  return percentToWad(x.toFixed(16));
}

/**
 * Per hour = per interval × 60 / interval minutes. Bigint division truncates toward zero
 * (div_trunc); the remainder is below 1 WAD unit (1e-18 of notional per hour).
 */
export function perHourWad(perIntervalWad: bigint, intervalMinutes: number): bigint {
  if (!Number.isSafeInteger(intervalMinutes) || intervalMinutes <= 0) {
    throw new RangeError(`interval ${intervalMinutes}`);
  }
  return (perIntervalWad * 60n) / BigInt(intervalMinutes);
}

/** A float64 display value as a decimal string with at most `dp` decimals, no trailing zeros. */
export function displayDecimal(x: number, dp: number): string {
  if (!Number.isFinite(x) || Math.abs(x) >= 1e15) throw new RangeError(`not displayable: ${x}`);
  const s = x.toFixed(dp);
  const t = s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
  return t === "-0" ? "0" : t;
}

// ---------------------------------------------------------------------------------------------
// The table

/** Phoenix's row: its last applied print (Phoenix, external), never CoinGecko's Phoenix row. */
export type PhoenixRow =
  | {
      ok: true;
      source: "phoenix-external";
      /** The hour boundary the print settles, unix seconds. */
      boundary: number;
      /** Phoenix's own string, percent per hour. */
      pct: string;
      perHourWad: string;
      annualWad: string;
      fetchedAt: number;
      staleReason?: string;
    }
  | { ok: false; source: "phoenix-external"; error: string };

export interface VenueBase {
  venue: VenueId;
  name: string;
  /** The venue's ticker that is compared. */
  ticker: string;
}

export type VenueRow =
  | (VenueBase & {
      status: "quoted";
      rateKind: RateKind;
      /** CoinGecko's figure, percent per interval, as a decimal string. */
      nativePct: string;
      interval: Interval;
      /** Fraction of notional per hour, WAD. */
      perHourWad: string;
      /** `perHourWad` × 8,760, simple, not compounded. */
      annualWad: string;
      /**
       * Phoenix's applied print minus this venue, per hour, WAD. Null without a Phoenix print, or
       * when the interval is only assumed (`interval.verified` false).
       */
      gapPerHourWad: string | null;
      gapAnnualWad: string | null;
      /** CoinGecko's open interest, USD. */
      oiUsd: string | null;
      oiSides: OiSides;
      /** CoinGecko's basis, percent: (index − last) / last × 100, positive = perp below index. */
      basisPct: string | null;
      /** CoinGecko's last price, as it sent it. */
      price: string | null;
      /** CoinGecko's `last_traded_at`: its snapshot time for this row, unix seconds. */
      asOf: number;
    })
  /** No row in CoinGecko's answer: it lists only tickers traded in the last 24 h. */
  | (VenueBase & { status: "not_quoted" })
  /** A row exists but failed validation. */
  | (VenueBase & { status: "invalid"; error: string })
  /** CoinGecko has not been read successfully yet. */
  | (VenueBase & { status: "no_data" });

export interface Spot {
  /** CoinGecko spot, USD. */
  usd: string;
  change24hPct: string | null;
  at: number;
}

/**
 * CoinGecko's open interest and basis for Phoenix's own perp (its row of the same call). Display
 * only, beside Phoenix's applied print; the rate on that row is never read.
 */
export interface PhoenixMarketData {
  /** CoinGecko's Phoenix symbol, e.g. "SOL". */
  ticker: string;
  oiUsd: string | null;
  basisPct: string | null;
  asOf: number;
}

export interface VenueMarketTable {
  symbol: string;
  coinId: string;
  spot: Spot | null;
  phoenix: PhoenixRow;
  /** Null: no valid Phoenix row in CoinGecko's answer, or CoinGecko not read. */
  phoenixMarket: PhoenixMarketData | null;
  venues: VenueRow[];
}

export interface CoinGeckoInput {
  rows: readonly RawRow[];
  prices: SimplePrices | null;
}

/** Phoenix's row from the app's funding cache (`marketFunding`). */
export function phoenixRow(f: MarketFunding): PhoenixRow {
  if (!f.ok) return { ok: false, source: "phoenix-external", error: f.error };
  const wad = BigInt(f.last.wad);
  return {
    ok: true,
    source: "phoenix-external",
    boundary: f.last.boundary,
    pct: f.last.pct,
    perHourWad: wad.toString(),
    annualWad: simpleAnnual(wad).toString(),
    fetchedAt: f.fetchedAt,
    ...(f.staleReason !== undefined ? { staleReason: f.staleReason } : {}),
  };
}

function venueRow(
  venue: VenueConfig,
  market: VenueMarket,
  cg: CoinGeckoInput | null,
  intervals: IntervalTable,
  phoenix: PhoenixRow,
  now: number,
): VenueRow {
  const ticker = market.tickers[venue.id];
  const base: VenueBase = { venue: venue.id, name: venue.name, ticker };
  if (cg === null) return { ...base, status: "no_data" };
  const matches = cg.rows.filter(
    (r) => r.exchange_id === venue.cgExchangeId && r.symbol === ticker,
  );
  if (matches.length === 0) return { ...base, status: "not_quoted" };
  if (matches.length > 1) {
    return { ...base, status: "invalid", error: `${matches.length} rows for ${ticker}` };
  }
  const p = DerivativeRow.safeParse(matches[0]);
  if (!p.success) return { ...base, status: "invalid", error: p.error.message };
  const row = p.data;
  if (row.coin_id !== market.coinId) {
    return {
      ...base,
      status: "invalid",
      error: `coin_id ${row.coin_id}, expected ${market.coinId}`,
    };
  }
  try {
    return quotedRow(base, venue, row, intervals, phoenix, now);
  } catch (e) {
    // A rate of 100 % or more per interval. The schema bounds every display field; this also
    // keeps any other odd row from failing every market.
    return { ...base, status: "invalid", error: (e as Error).message };
  }
}

function quotedRow(
  base: VenueBase,
  venue: VenueConfig,
  row: DerivativeRow,
  intervals: IntervalTable,
  phoenix: PhoenixRow,
  now: number,
): VenueRow {
  const ticker = base.ticker;
  const nativeWad = cgPercentToWad(row.funding_rate);
  const interval = resolveInterval(venue, ticker, intervals, now);
  const hourly = perHourWad(nativeWad, interval.minutes);
  // An assumed interval may be wrong by a factor of 2 or more: no gap, so no badge either.
  const gap = phoenix.ok && interval.verified ? BigInt(phoenix.perHourWad) - hourly : null;
  return {
    ...base,
    status: "quoted",
    rateKind: venue.rateKind,
    nativePct: displayDecimal(row.funding_rate, 16),
    interval,
    perHourWad: hourly.toString(),
    annualWad: simpleAnnual(hourly).toString(),
    gapPerHourWad: gap === null ? null : gap.toString(),
    gapAnnualWad: gap === null ? null : simpleAnnual(gap).toString(),
    oiUsd: row.open_interest === null ? null : displayDecimal(row.open_interest, 2),
    oiSides: venue.oiSides,
    basisPct: row.basis === null ? null : displayDecimal(row.basis, 6),
    price: row.price,
    asOf: row.last_traded_at,
  };
}

function spotOf(market: VenueMarket, prices: SimplePrices | null): Spot | null {
  const p = prices?.[market.coinId];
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

function phoenixMarketOf(market: VenueMarket, cg: CoinGeckoInput | null): PhoenixMarketData | null {
  if (cg === null) return null;
  const matches = cg.rows.filter(
    (r) => r.exchange_id === PHOENIX_CG_EXCHANGE_ID && r.symbol === market.symbol,
  );
  if (matches.length !== 1) return null;
  const p = DerivativeRow.safeParse(matches[0]);
  if (!p.success || p.data.coin_id !== market.coinId) return null;
  const row = p.data;
  try {
    return {
      ticker: row.symbol,
      oiUsd: row.open_interest === null ? null : displayDecimal(row.open_interest, 2),
      basisPct: row.basis === null ? null : displayDecimal(row.basis, 6),
      asOf: row.last_traded_at,
    };
  } catch {
    return null;
  }
}

/**
 * One market's table: Phoenix first (from `phoenix`, never from CoinGecko's Phoenix row), then one
 * row per whitelisted venue in `VENUES` order. `cg` null: CoinGecko never read successfully.
 */
export function buildMarket(
  market: VenueMarket,
  cg: CoinGeckoInput | null,
  intervals: IntervalTable,
  phoenix: MarketFunding,
  now: number,
): VenueMarketTable {
  const ph = phoenixRow(phoenix);
  return {
    symbol: market.symbol,
    coinId: market.coinId,
    spot: spotOf(market, cg?.prices ?? null),
    phoenix: ph,
    phoenixMarket: phoenixMarketOf(market, cg),
    venues: VENUES.map((v) => venueRow(v, market, cg, intervals, ph, now)),
  };
}

/** The newest `last_traded_at` among the whitelisted rows: "CoinGecko snapshot hh:mm UTC". */
export function snapshotTime(rows: readonly RawRow[]): number | null {
  let best: number | null = null;
  for (const m of VENUE_MARKETS) {
    for (const v of VENUES) {
      for (const r of rows) {
        if (r.exchange_id !== v.cgExchangeId || r.symbol !== m.tickers[v.id]) continue;
        const t = r.last_traded_at;
        if (typeof t === "number" && Number.isSafeInteger(t) && (best === null || t > best))
          best = t;
      }
    }
  }
  return best;
}

/** No interval read: every Binance and Bybit interval from the table, OKX assumed. */
export const NO_INTERVALS: IntervalTable = { bybit: new Map(), okx: new Map() };

/**
 * The body `/api/venues` sends when the venue table could not be built at all: Phoenix's rows
 * (from `phoenix`, one per `VENUE_MARKETS` entry, in order) and no venue figure, with `error`.
 */
export function phoenixOnlySnapshot(
  now: number,
  phoenix: readonly MarketFunding[],
  error: string,
): VenuesSnapshot {
  return {
    attribution: "Data by CoinGecko API",
    generatedAt: now,
    coingecko: { ok: false, error },
    markets: VENUE_MARKETS.map((m, i) =>
      buildMarket(
        m,
        null,
        NO_INTERVALS,
        phoenix[i] ?? { symbol: m.symbol, ok: false, error: "not read", fetchedAt: now },
        now,
      ),
    ),
  };
}

/** What `/api/venues` will return (A2). WAD values are decimal strings; times are unix seconds. */
export interface VenuesSnapshot {
  attribution: "Data by CoinGecko API";
  /** Server time when assembled. */
  generatedAt: number;
  coingecko:
    | {
        ok: true;
        /** Newest CoinGecko snapshot time among the whitelisted rows. */
        snapshotAt: number | null;
        /** When `/derivatives` was last read successfully. */
        fetchedAt: number;
        /** Set when the latest read failed and this is the previous good read. */
        staleReason?: string;
        /** Set when `/simple/price` failed; spot is then the previous good read, or null. */
        spotStaleReason?: string;
        /** Set when CoinGecko listed more rows than the one page read. */
        incomplete?: string;
      }
    | { ok: false; error: string };
  markets: VenueMarketTable[];
}
