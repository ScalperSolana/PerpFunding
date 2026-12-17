/**
 * The one "Funding across venues" cache per server process, shared by every visitor.
 *
 * Request rate (engineering-rules §7; the constants and their reasons are in
 * `lib/venues/source.ts`): CoinGecko, one `/derivatives` and one `/simple/price` call at most
 * every 5 minutes (24 calls an hour; at most 120 an hour while it fails, none without
 * `COINGECKO_API_KEY`); funding intervals about every 6 hours (Binance 1, Bybit 4, OKX 4 to 8
 * calls); Phoenix none: its row is `marketFunding`'s cached last applied print, the same read as
 * the Markets page. Concurrent callers share one in-flight load.
 *
 * `COINGECKO_API_KEY` is server-only: read here from the environment, sent only in CoinGecko's
 * key header (`x-cg-pro-api-key`, or `x-cg-demo-api-key` with `COINGECKO_KEY_HEADER`), never
 * logged or returned. `COINGECKO_BASE_URL` picks the host (default the Pro API).
 */

import type { MarketFunding } from "@funding/feed-client";
import {
  VENUE_MARKETS,
  coingeckoApi,
  phoenixOnlySnapshot,
  type VenuesSnapshot,
} from "@/lib/venues/model";
import { createVenuesSource, type RawCoinGecko, type VenuesSource } from "@/lib/venues/source";
import { marketFunding } from "./funding";

// Pinned to globalThis because Next.js may load this module once per route bundle (as funding.ts).
const KEY = Symbol.for("perpfunding.venuesSource");
const g = globalThis as typeof globalThis & { [KEY]?: VenuesSource };

/** Every whitelisted market: Phoenix's applied print and each venue's normalised rate. */
function source(): VenuesSource {
  return (g[KEY] ??= createVenuesSource({
    fetch: (input, init) => fetch(input, init),
    now: () => Math.floor(Date.now() / 1000),
    apiKey: () => process.env.COINGECKO_API_KEY,
    api: coingeckoApi(process.env),
    phoenix: marketFunding,
  }));
}

export async function venuesSnapshot(): Promise<VenuesSnapshot> {
  return source().snapshot();
}

/** The same cached CoinGecko read, raw rows included (no extra request). */
export async function venuesRaw(): Promise<RawCoinGecko> {
  return source().raw();
}

/**
 * The body when `venuesSnapshot` failed: Phoenix's rows, read again on their own, and no venue
 * figure. `error` is shown on the page; it names no URL, header or key.
 */
export async function venuesFallback(error: string): Promise<VenuesSnapshot> {
  const now = Math.floor(Date.now() / 1000);
  const phoenix = await Promise.all(
    VENUE_MARKETS.map((m) =>
      marketFunding(m.symbol).catch((e: unknown): MarketFunding => ({
        symbol: m.symbol,
        ok: false,
        error: e instanceof Error ? e.message : String(e),
        fetchedAt: now,
      })),
    ),
  );
  return phoenixOnlySnapshot(now, phoenix, error);
}
