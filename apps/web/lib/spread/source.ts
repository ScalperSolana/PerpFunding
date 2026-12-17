/**
 * The cache of Hyperliquid's settled hourly funding for the spread markets: one series per coin,
 * built from injected `fetch` and clock. `lib/server/spreads.ts` holds the one instance per server
 * process. Relative `.ts` imports only, so a Node script can run it as is.
 *
 * Request rate to api.hyperliquid.xyz (engineering-rules §7), per coin (SOL, BTC, ETH), the same
 * schedule as Phoenix's cache (`lib/server/funding.ts`):
 * - the first load asks for the last 31 days, 744 rows, in pages of at most 500: two requests;
 * - after that, one request asking only for rows after the last one kept, when the cached series
 *   already holds the latest boundary's print: reused until the next hour begins, about one
 *   request an hour;
 * - while the latest boundary's print has not appeared (the first seconds of an hour), at most one
 *   request every 20 seconds; after a failed request, at most one every 30 seconds.
 * Concurrent callers share one in-flight load; visitors never cause extra requests. Normal case
 * 3 requests an hour for the three coins; worst case 9 a minute, far inside Hyperliquid's
 * documented per-IP budget for info requests (1,200 weight a minute).
 *
 * No key: the info API is public. Error strings name the host and path only.
 */

import {
  HL_PAGE_ROWS,
  HYPERLIQUID_INFO,
  fundingHistoryBody,
  parseFundingHistory,
  type HlCoin,
  type HlPrint,
} from "./hyperliquid.ts";
import { HOUR_S, boundaryAt } from "./math.ts";

export const HISTORY_DAYS = 31;
export const AWAIT_RETRY_S = 20;
export const ERROR_RETRY_S = 30;
/** Pages per load at most: 31 days is 744 rows, two pages; a third covers an odd extra row. */
const MAX_PAGES = 3;
const TIMEOUT_MS = 10_000;

export interface HlSourceDeps {
  fetch: typeof fetch;
  /** Unix seconds. */
  now: () => number;
}

export type HlHistory =
  | {
      ok: true;
      coin: HlCoin;
      /** Settled prints of the last 31 days, oldest first. */
      prints: HlPrint[];
      /** When the series was last read successfully, unix seconds. */
      fetchedAt: number;
      /** Set when the latest read failed and this is the previous good series. */
      staleReason?: string;
    }
  | { ok: false; coin: HlCoin; error: string; fetchedAt: number };

interface Entry {
  prints: HlPrint[] | null;
  fetchedAt: number;
  error?: string;
  refreshAfter: number;
  inflight?: Promise<void> | undefined;
}

async function postJson(f: typeof fetch, body: string): Promise<unknown> {
  const u = new URL(HYPERLIQUID_INFO);
  const where = `${u.host}${u.pathname}`;
  let res: Response;
  try {
    res = await f(HYPERLIQUID_INFO, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    throw new Error(`${where}: request failed: ${(e as Error).message}`);
  }
  if (!res.ok) throw new Error(`${where}: HTTP ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new Error(`${where}: response is not JSON`);
  }
}

/**
 * Append `next` to `kept` (both oldest first): a row with a time already kept is the same row
 * read again and is dropped; the series is then cut to rows newer than `cutoff` (unix seconds).
 */
export function mergePrints(kept: readonly HlPrint[], next: readonly HlPrint[], cutoff: number) {
  const last = kept.at(-1)?.timeMs ?? -1;
  const merged = [...kept, ...next.filter((p) => p.timeMs > last)];
  return merged.filter((p) => p.boundary > cutoff);
}

export function createHyperliquidSource(deps: HlSourceDeps) {
  const cache = new Map<HlCoin, Entry>();

  async function load(coin: HlCoin, e: Entry): Promise<void> {
    const t = deps.now();
    try {
      let rows = e.prints ?? [];
      let start = rows.length > 0 ? rows.at(-1)!.timeMs + 1 : (t - HISTORY_DAYS * 86_400) * 1000;
      for (let page = 0; page < MAX_PAGES; page++) {
        const got = parseFundingHistory(
          coin,
          await postJson(deps.fetch, fundingHistoryBody(coin, start)),
        );
        rows = mergePrints(rows, got, t - HISTORY_DAYS * 86_400);
        if (got.length < HL_PAGE_ROWS) break;
        start = got.at(-1)!.timeMs + 1;
      }
      e.prints = rows;
      e.fetchedAt = t;
      delete e.error;
      const current = boundaryAt(t);
      const last = rows.at(-1)?.boundary ?? 0;
      e.refreshAfter = last >= current ? current + HOUR_S + 2 : t + AWAIT_RETRY_S;
    } catch (err) {
      e.error = err instanceof Error ? err.message : String(err);
      console.warn(`spreads: Hyperliquid ${coin}: ${e.error}`);
      e.refreshAfter = t + ERROR_RETRY_S;
      if (e.prints === null) e.fetchedAt = t;
    }
  }

  /** One coin's settled history, refreshed when due. Never throws. */
  async function history(coin: HlCoin): Promise<HlHistory> {
    let e = cache.get(coin);
    if (!e) {
      e = { prints: null, fetchedAt: 0, refreshAfter: 0 };
      cache.set(coin, e);
    }
    if (!e.inflight && deps.now() >= e.refreshAfter) {
      const entry = e;
      entry.inflight = load(coin, entry).finally(() => {
        entry.inflight = undefined;
      });
    }
    if (e.inflight) await e.inflight;
    if (e.prints === null) {
      return { ok: false, coin, error: e.error ?? "loading", fetchedAt: e.fetchedAt };
    }
    return {
      ok: true,
      coin,
      prints: e.prints,
      fetchedAt: e.fetchedAt,
      ...(e.error !== undefined ? { staleReason: e.error } : {}),
    };
  }

  return { history };
}

export type HyperliquidSource = ReturnType<typeof createHyperliquidSource>;
