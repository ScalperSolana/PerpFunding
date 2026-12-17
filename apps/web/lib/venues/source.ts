/**
 * The fetching and caching half of "Funding across venues": `createVenuesSource` builds one cache
 * from injected `fetch`, clock, key and Phoenix reader. `lib/server/venues.ts` holds the one
 * instance per server process; `model.ts` is the pure half (whitelist, validation, intervals,
 * normalisation, the table). Relative `.ts` imports only, so a Node script can run it as is.
 *
 * Request rate (engineering-rules §7). Requests happen only when a caller asks and the entry is
 * due; concurrent callers share one in-flight load. Visitors never cause extra requests.
 * - CoinGecko (pro-api.coingecko.com, key in `COINGECKO_API_KEY`): one `/derivatives` and one
 *   `/simple/price` call per load, at most one load every 5 minutes (24 calls an hour); after a
 *   failed load, at most one every 60 s (120 calls an hour at worst). CoinGecko's own snapshot
 *   changes about every 5 minutes. The key in use allows 500 a minute and 500,000 a month.
 *   With no key set, no request is made.
 * - Funding intervals, refreshed with a CoinGecko load once older than 5 h 45 min, so a read is
 *   never older than 6 h while loads succeed; after a failure, at most one try every 10 minutes:
 *   Binance `GET /fapi/v1/fundingInfo` (one call, about 140 kB), Bybit
 *   `GET /v5/market/instruments-info` (one call per market, 4), OKX
 *   `GET /api/v5/public/funding-rate` (one call per market, 4; `www.okx.com` first, then
 *   `my.okx.com` when the first does not answer, so at most 8; the host that last answered is
 *   tried first). About 9 to 13 calls every 6 h.
 * - Phoenix: none of its own. In the app, Phoenix's row is the last applied print from
 *   `lib/server/funding.ts`'s cache, the same read as the Markets page.
 *
 * Staleness: when a CoinGecko load fails, the previous good read is served with `staleReason`, as
 * `funding.ts` does. An interval never read comes from the committed table of 2026-12-11
 * (`KNOWN_INTERVALS`: Binance and Bybit refuse a US-hosted server), else 8 h assumed and flagged
 * unverified, with no gap; a read older than 6 h is kept and says so.
 * Error strings never carry a request header or the key.
 */

import type { MarketFunding } from "@funding/feed-client";
import {
  VENUE_MARKETS,
  DERIVATIVES_PER_PAGE,
  buildMarket,
  derivativesUrl,
  parseBinanceFundingInfo,
  parseBybitInstrument,
  parseDerivatives,
  parseOkxFundingRate,
  parseSimplePrice,
  simplePriceUrl,
  snapshotTime,
  PRO_API,
  type CoinGeckoApi,
  type IntervalRead,
  type IntervalTable,
  type RawRow,
  type SimplePrices,
  type VenuesSnapshot,
} from "./model.ts";

export const CG_REFRESH_S = 300;
export const CG_ERROR_RETRY_S = 60;
export const INTERVAL_REFRESH_S = 5 * 3600 + 45 * 60;
export const INTERVAL_ERROR_RETRY_S = 600;
const CG_TIMEOUT_MS = 15_000;
const INTERVAL_TIMEOUT_MS = 5_000;

export const BINANCE_FUNDING_INFO = "https://fapi.binance.com/fapi/v1/fundingInfo";
export const bybitInstrumentUrl = (symbol: string) =>
  `https://api.bybit.com/v5/market/instruments-info?category=linear&symbol=${encodeURIComponent(symbol)}`;
export const OKX_HOSTS = ["https://www.okx.com", "https://my.okx.com"] as const;
export const okxFundingRateUrl = (host: string, instId: string) =>
  `${host}/api/v5/public/funding-rate?instId=${encodeURIComponent(instId)}`;

export interface VenuesDeps {
  fetch: typeof fetch;
  /** Unix seconds. */
  now: () => number;
  apiKey: () => string | undefined;
  /** Host and key header; default the Pro API (`coingeckoApi` reads them from the env). */
  api?: CoinGeckoApi;
  phoenix: (symbol: string) => Promise<MarketFunding>;
}

interface Part<T> {
  value: T;
  fetchedAt: number;
}

interface CgState {
  derivatives?: Part<RawRow[]>;
  prices?: Part<SimplePrices>;
  /** Why the latest load failed; cleared by a good load. */
  staleReason?: string;
  /** Set when the latest `/derivatives` answer had more rows than one page. */
  incomplete?: string | undefined;
  spotStaleReason?: string;
  /** Unix seconds after which a new load is allowed. */
  refreshAfter: number;
  inflight?: Promise<void> | undefined;
}

interface IntervalState {
  binance?: { readAt: number; bySymbol: ReadonlyMap<string, number> };
  bybit: Map<string, IntervalRead>;
  okx: Map<string, IntervalRead>;
  /** The OKX host that last answered: tried first next time. */
  okxHost?: string;
  /** Per source key ("binance", "bybit:SOLUSDT", "okx:SOL-USDT-SWAP"): no new try before this. */
  nextTry: Map<string, number>;
}

class HttpError extends Error {
  override name = "HttpError";
}

/** One GET, JSON body. The message names the URL's host and path only, never a header. */
async function getJson(
  f: typeof fetch,
  url: string,
  timeoutMs: number,
  headers: Record<string, string> = {},
): Promise<unknown> {
  return (await getJsonWithHeaders(f, url, timeoutMs, headers)).body;
}

async function getJsonWithHeaders(
  f: typeof fetch,
  url: string,
  timeoutMs: number,
  headers: Record<string, string> = {},
): Promise<{ body: unknown; headers: Headers }> {
  const u = new URL(url);
  const where = `${u.host}${u.pathname}`;
  let res: Response;
  try {
    res = await f(url, {
      headers: { accept: "application/json", ...headers },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    throw new HttpError(`${where}: request failed: ${(e as Error).message}`);
  }
  if (!res.ok) throw new HttpError(`${where}: HTTP ${res.status}`);
  try {
    return { body: await res.json(), headers: res.headers };
  } catch {
    throw new HttpError(`${where}: response is not JSON`);
  }
}

/**
 * CoinGecko's `total` header against the one page read: a message when rows were left on later
 * pages (a whitelisted ticker there would read "not quoted"), else undefined.
 */
export function pageShortfall(total: string | null, perPage: number): string | undefined {
  if (total === null || !/^\d+$/.test(total.trim())) return undefined;
  const n = Number(total.trim());
  return n > perPage
    ? `CoinGecko listed ${n} rows; only the first ${perPage} were read`
    : undefined;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createVenuesSource(deps: VenuesDeps) {
  const cg: CgState = { refreshAfter: 0 };
  const iv: IntervalState = { bybit: new Map(), okx: new Map(), nextTry: new Map() };

  const okxHosts = (): string[] =>
    iv.okxHost === undefined
      ? [...OKX_HOSTS]
      : [iv.okxHost, ...OKX_HOSTS.filter((h) => h !== iv.okxHost)];

  /** True when `key` should be read now: never read or read long ago, and not tried recently. */
  const due = (key: string, readAt: number | undefined, t: number) =>
    (readAt === undefined || t - readAt >= INTERVAL_REFRESH_S) && t >= (iv.nextTry.get(key) ?? 0);

  async function attempt(key: string, t: number, run: () => Promise<void>): Promise<void> {
    try {
      await run();
      iv.nextTry.delete(key);
    } catch (e) {
      iv.nextTry.set(key, t + INTERVAL_ERROR_RETRY_S);
      console.warn(`venues: interval ${key}: ${message(e)}`);
    }
  }

  /** Refresh every due interval, in parallel. Never throws; a failure leaves the old read. */
  async function refreshIntervals(t: number): Promise<void> {
    const jobs: Promise<void>[] = [];
    if (due("binance", iv.binance?.readAt, t)) {
      jobs.push(
        attempt("binance", t, async () => {
          const body = await getJson(deps.fetch, BINANCE_FUNDING_INFO, INTERVAL_TIMEOUT_MS);
          iv.binance = { readAt: t, bySymbol: parseBinanceFundingInfo(body) };
        }),
      );
    }
    for (const m of VENUE_MARKETS) {
      const by = m.tickers.bybit;
      if (due(`bybit:${by}`, iv.bybit.get(by)?.readAt, t)) {
        jobs.push(
          attempt(`bybit:${by}`, t, async () => {
            const body = await getJson(deps.fetch, bybitInstrumentUrl(by), INTERVAL_TIMEOUT_MS);
            iv.bybit.set(by, { minutes: parseBybitInstrument(body, by), readAt: t });
          }),
        );
      }
      const ok = m.tickers.okx;
      if (due(`okx:${ok}`, iv.okx.get(ok)?.readAt, t)) {
        jobs.push(
          attempt(`okx:${ok}`, t, async () => {
            const errors: string[] = [];
            for (const host of okxHosts()) {
              try {
                const body = await getJson(
                  deps.fetch,
                  okxFundingRateUrl(host, ok),
                  INTERVAL_TIMEOUT_MS,
                );
                iv.okx.set(ok, { minutes: parseOkxFundingRate(body, ok), readAt: t });
                iv.okxHost = host;
                return;
              } catch (e) {
                errors.push(message(e));
              }
            }
            throw new Error(errors.join("; "));
          }),
        );
      }
    }
    await Promise.all(jobs);
  }

  async function loadCoinGecko(t: number): Promise<void> {
    const key = deps.apiKey()?.trim();
    if (!key) {
      cg.staleReason = "COINGECKO_API_KEY is not set";
      cg.refreshAfter = t + CG_ERROR_RETRY_S;
      return;
    }
    const api = deps.api ?? PRO_API;
    const headers = { [api.keyHeader]: key };
    const [d, p] = await Promise.allSettled([
      getJsonWithHeaders(deps.fetch, derivativesUrl(api.base), CG_TIMEOUT_MS, headers).then(
        (r) => ({
          rows: parseDerivatives(r.body),
          incomplete: pageShortfall(r.headers.get("total"), DERIVATIVES_PER_PAGE),
        }),
      ),
      getJson(deps.fetch, simplePriceUrl(api.base), CG_TIMEOUT_MS, headers).then(parseSimplePrice),
      refreshIntervals(t),
    ]);
    if (d.status === "fulfilled") {
      cg.derivatives = { value: d.value.rows, fetchedAt: t };
      cg.incomplete = d.value.incomplete;
      if (cg.incomplete !== undefined) console.warn(`venues: ${cg.incomplete}`);
      delete cg.staleReason;
    } else {
      cg.staleReason = message(d.reason);
    }
    if (p.status === "fulfilled") {
      cg.prices = { value: p.value, fetchedAt: t };
      delete cg.spotStaleReason;
    } else {
      cg.spotStaleReason = message(p.reason);
    }
    const failed = d.status === "rejected" || p.status === "rejected";
    cg.refreshAfter = t + (failed ? CG_ERROR_RETRY_S : CG_REFRESH_S);
  }

  /** Load CoinGecko when due; concurrent callers share one load. */
  function ensureFresh(): Promise<void> {
    if (cg.inflight) return cg.inflight;
    const t = deps.now();
    if (t < cg.refreshAfter) return Promise.resolve();
    cg.inflight = loadCoinGecko(t).finally(() => {
      cg.inflight = undefined;
    });
    return cg.inflight;
  }

  async function snapshot(): Promise<VenuesSnapshot> {
    await ensureFresh();
    const phoenix = await Promise.all(VENUE_MARKETS.map((m) => deps.phoenix(m.symbol)));
    const t = deps.now();
    const table: IntervalTable = {
      ...(iv.binance ? { binance: iv.binance } : {}),
      bybit: iv.bybit,
      okx: iv.okx,
    };
    const d = cg.derivatives;
    const input = d ? { rows: d.value, prices: cg.prices?.value ?? null } : null;
    const coingecko: VenuesSnapshot["coingecko"] = d
      ? {
          ok: true,
          snapshotAt: snapshotTime(d.value),
          fetchedAt: d.fetchedAt,
          ...(cg.staleReason !== undefined ? { staleReason: cg.staleReason } : {}),
          ...(cg.spotStaleReason !== undefined ? { spotStaleReason: cg.spotStaleReason } : {}),
          ...(cg.incomplete !== undefined ? { incomplete: cg.incomplete } : {}),
        }
      : { ok: false, error: cg.staleReason ?? "loading" };
    return {
      attribution: "Data by CoinGecko API",
      generatedAt: t,
      coingecko,
      markets: VENUE_MARKETS.map((m, i) => {
        try {
          return buildMarket(m, input, table, phoenix[i]!, t);
        } catch (e) {
          // Every row is validated and bounded, so this is not expected; if it happens, this
          // market keeps its Phoenix row and the others are unaffected.
          console.warn(`venues: ${m.symbol}: table not built: ${message(e)}`);
          return buildMarket(m, null, table, phoenix[i]!, t);
        }
      }),
    };
  }

  /**
   * The same cached CoinGecko read, raw, for the spread and arbitrage views (06 §6.5 "Spread and
   * arbitrage"; Q145): every whitelisted row including CoinGecko's Phoenix row, which this module's
   * own table never uses as a rate. No extra request: the same load as `snapshot`.
   */
  async function raw(): Promise<RawCoinGecko> {
    await ensureFresh();
    const table: IntervalTable = {
      ...(iv.binance ? { binance: iv.binance } : {}),
      bybit: iv.bybit,
      okx: iv.okx,
    };
    const d = cg.derivatives;
    return {
      rows: d?.value ?? null,
      prices: cg.prices?.value ?? null,
      fetchedAt: d?.fetchedAt ?? null,
      snapshotAt: d ? snapshotTime(d.value) : null,
      intervals: table,
      ...(cg.staleReason !== undefined ? { staleReason: cg.staleReason } : {}),
    };
  }

  return { snapshot, raw };
}

/** `raw()`'s answer: rows null when CoinGecko has never been read successfully. */
export interface RawCoinGecko {
  rows: RawRow[] | null;
  prices: SimplePrices | null;
  fetchedAt: number | null;
  snapshotAt: number | null;
  intervals: IntervalTable;
  /** Why the latest load failed (or why none is made); the rows are then the last good ones. */
  staleReason?: string;
}

export type VenuesSource = ReturnType<typeof createVenuesSource>;
