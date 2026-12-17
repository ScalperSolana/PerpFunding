/**
 * Server reads for the Hedge screen (06 §6.6), through the pinned Rise package (0.12.1):
 *
 * - **Positions**: Phoenix's `GET /v1/trader/state/{authority}` through Rise's
 *   `PhoenixHttpClient.traders().getTraderStateSnapshot`, validated by Rise's own schema. One call
 *   returns every subaccount (cross margin and isolated) of trader PDA index 0.
 * - **Mark**: the perp asset map read over RPC and decoded by Rise's `decodePerpAssetMap`
 *   (`mark_price.ticks`, `tick_size`; 05 §5.4). The same account the protocol reads.
 *
 * Request rate (engineering-rules §7):
 * - perp asset map: at most one `getAccountInfo` (about 1.6 MB) every 30 s, only while the Hedge
 *   screen is used; concurrent callers share one request;
 * - trader state: at most one read per address every 15 s (two requests if the first never reached
 *   Phoenix); at most 256 addresses cached.
 * A read failure is reported, never replaced by an older or a guessed value.
 */

import { PhoenixHttpClient, decodePerpAssetMap } from "@ellipsis-labs/rise";
import {
  hedgeResponse,
  marksFromAssetMap,
  type HedgeResponse,
  type MarkInfo,
} from "@/lib/hedge/extract";
import { getAccountBytes } from "./rpc";

/** 05 §5.2 [V]. */
export const PERP_ASSET_MAP = "2nHGAaEw3D5dd4hVueaUNoygkQFmoeKqRQWnSPqSMFUC";

const MARKS_TTL_MS = 30_000;
const TRADER_TTL_MS = 15_000;
const TRADER_CACHE_MAX = 256;

interface Marks {
  slot: number;
  bySymbol: Map<string, MarkInfo>;
  at: number;
}

interface Cache {
  marks?: Marks;
  marksInflight?: Promise<Marks> | undefined;
  traders: Map<string, { at: number; value: Promise<HedgeResponse> }>;
  http?: PhoenixHttpClient;
}

const KEY = Symbol.for("perpfunding.hedgeCache");
const g = globalThis as typeof globalThis & { [KEY]?: Cache };
const cache: Cache = (g[KEY] ??= { traders: new Map() });

async function loadMarks(): Promise<Marks> {
  const acct = await getAccountBytes(PERP_ASSET_MAP);
  if (acct === null) throw new Error("perp asset map not found");
  return {
    slot: acct.slot,
    bySymbol: marksFromAssetMap(decodePerpAssetMap(acct.data)),
    at: Date.now(),
  };
}

async function marks(): Promise<Marks> {
  const m = cache.marks;
  if (m && Date.now() - m.at < MARKS_TTL_MS) return m;
  cache.marksInflight ??= loadMarks()
    .then((next) => {
      cache.marks = next;
      return next;
    })
    .finally(() => {
      cache.marksInflight = undefined;
    });
  return cache.marksInflight;
}

const http = () => (cache.http ??= new PhoenixHttpClient({ timeout: 15_000 }));

/** Rise's message for a request that never reached Phoenix (no HTTP status, no body). */
const NETWORK_FAILURE = "Failed to connect to the Phoenix HTTP API";

/**
 * One retry, as for RPC reads, and only when the request never reached Phoenix: an HTTP status
 * or a schema failure is reported at once.
 */
async function traderState(authority: string) {
  try {
    return await http().traders().getTraderStateSnapshot(authority);
  } catch (err) {
    if (!(err instanceof Error) || !err.message.startsWith(NETWORK_FAILURE)) throw err;
    console.warn(`Phoenix trader state failed once, retrying: ${err.message}`);
    return http().traders().getTraderStateSnapshot(authority);
  }
}

async function load(authority: string): Promise<HedgeResponse> {
  const [state, m] = await Promise.all([traderState(authority), marks()]);
  return hedgeResponse(authority, state, m.bySymbol, m.slot);
}

/** The Hedge body for one Phoenix authority (already validated as an address). */
export function hedgeFor(authority: string): Promise<HedgeResponse> {
  const now = Date.now();
  const hit = cache.traders.get(authority);
  if (hit && now - hit.at < TRADER_TTL_MS) return hit.value;
  const value = load(authority);
  // A failed read is not cached.
  value.catch(() => {
    if (cache.traders.get(authority)?.value === value) cache.traders.delete(authority);
  });
  cache.traders.set(authority, { at: now, value });
  if (cache.traders.size > TRADER_CACHE_MAX) {
    const oldest = cache.traders.keys().next().value;
    if (oldest !== undefined) cache.traders.delete(oldest);
  }
  return value;
}
