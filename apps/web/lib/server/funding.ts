/**
 * Server-side cache of Phoenix's hourly funding history, shared by every visitor.
 *
 * Request rate to perp-api.phoenix.trade (engineering-rules §7), per market:
 * - one request when the cached series already holds the print of the latest boundary: the entry
 *   is then reused until that boundary's next hour begins, about one request an hour;
 * - while the latest boundary's print has not appeared (normally the first few seconds of an
 *   hour), at most one request every 20 seconds;
 * - after a failed request, at most one every 30 seconds.
 * Concurrent callers share one in-flight request. Visitors never cause extra requests.
 * With four markets the worst case is 12 requests a minute, the normal case 4 an hour.
 *
 * Each request asks for the last 31 days (at most 744 prints) so the 30-day mean has its prints.
 */

import {
  boundaryAt,
  fetchRates,
  printToJson,
  summarize,
  type FundingSnapshot,
  type MarketFunding,
  type MarketFundingOk,
  type MarketHistory,
  type PrintJson,
} from "@funding/feed-client";
import { MARKETS } from "@/config/markets";

const DAY_S = 86_400;
const HISTORY_DAYS = 31;
const AWAIT_RETRY_S = 20;
const ERROR_RETRY_S = 30;

interface Entry {
  value: MarketFunding;
  /** Unix seconds after which a new request is allowed. */
  refreshAfter: number;
  inflight?: Promise<MarketFunding>;
  lastGood?: MarketFundingOk;
  /** Every print of `lastGood`'s read, for the Markets and Curve charts. */
  prints?: PrintJson[];
}

// One cache per server process: pinned to globalThis because Next.js may load this module once
// per route bundle (the landing page, the /app layout and /api/funding).
const KEY = Symbol.for("perpfunding.fundingCache");
const g = globalThis as typeof globalThis & { [KEY]?: Map<string, Entry> };
const cache: Map<string, Entry> = (g[KEY] ??= new Map<string, Entry>());
const nowS = () => Math.floor(Date.now() / 1000);

async function load(symbol: string, prev: Entry | undefined): Promise<Entry> {
  const t = nowS();
  try {
    const prints = await fetchRates({
      symbol,
      startMs: (t - HISTORY_DAYS * DAY_S) * 1000,
      endMs: t * 1000,
      limit: HISTORY_DAYS * 24 + 24,
    });
    const value = summarize(symbol, prints, t);
    // Fresh when the print of the boundary we are past is in; then wait for the next boundary.
    const current = boundaryAt(t);
    const refreshAfter = value.last.boundary >= current ? current + 3600 + 2 : t + AWAIT_RETRY_S;
    return { value, refreshAfter, lastGood: value, prints: prints.map(printToJson) };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const lastGood = prev?.lastGood;
    const value: MarketFunding = lastGood
      ? { ...lastGood, staleReason: error }
      : { symbol, ok: false, error, fetchedAt: t };
    return lastGood && prev?.prints
      ? { value, refreshAfter: t + ERROR_RETRY_S, lastGood, prints: prev.prints }
      : { value, refreshAfter: t + ERROR_RETRY_S };
  }
}

export async function marketFunding(symbol: string): Promise<MarketFunding> {
  const e = cache.get(symbol);
  if (e && (nowS() < e.refreshAfter || e.inflight)) return e.inflight ?? e.value;
  const inflight = load(symbol, e).then((next) => {
    cache.set(symbol, next);
    return next.value;
  });
  if (e) e.inflight = inflight;
  else
    cache.set(symbol, {
      value: { symbol, ok: false, error: "loading", fetchedAt: 0 },
      refreshAfter: 0,
      inflight,
    });
  return inflight;
}

/** Every configured market, in config order. */
export async function fundingSnapshot(): Promise<FundingSnapshot> {
  const markets = await Promise.all(MARKETS.map((m) => marketFunding(m.symbol)));
  return { source: "phoenix-external", generatedAt: nowS(), markets };
}

/**
 * One market's full cached history (31 days), from the same entry and the same request schedule
 * as `marketFunding`: it never adds a request to Phoenix.
 */
export async function marketHistory(symbol: string): Promise<MarketHistory> {
  const value = await marketFunding(symbol);
  const prints = cache.get(symbol)?.prints;
  if (!value.ok || prints === undefined) {
    const error = value.ok ? "no history" : value.error;
    return { source: "phoenix-external", symbol, ok: false, error, fetchedAt: value.fetchedAt };
  }
  return {
    source: "phoenix-external",
    symbol,
    ok: true,
    prints,
    fetchedAt: value.fetchedAt,
    ...(value.staleReason !== undefined ? { staleReason: value.staleReason } : {}),
  };
}
