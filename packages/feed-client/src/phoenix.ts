/**
 * Phoenix's public funding-history route, validated at the boundary (05 §5.7, engineering-rules §4).
 *
 * Only `GET /v1/funding/{symbol}/rates` is read. The overview route's `fundingRate` field MUST NOT
 * be used: its scale differs by market (research/phoenix-funding-source.md §3).
 *
 * This module makes exactly one request per call and keeps no cache. Callers own the request rate.
 */

import { z } from "zod";
import { percentToWad } from "@funding/quant/source";
import type { Print, PrintJson } from "./types.ts";

export const PHOENIX_API = "https://perp-api.phoenix.trade";
/** A print settles a few seconds after its boundary; 05 §5.7 matches within 300 s. */
export const MATCH_WINDOW_S = 300;
const HOUR = 3600;
const USER_AGENT = "Mozilla/5.0 (compatible; funding-reader/0.1)";

const Decimal = z.string().regex(/^-?\d+(\.\d+)?$/, "not a decimal string");

const RatesResponse = z.object({
  marketId: z.number().int(),
  symbol: z.string(),
  rates: z.array(
    z.object({
      timestamp: z.number().int().positive(),
      fundingRatePercentage: Decimal,
    }),
  ),
});

/** Symbols as the API names them: `SOL`, not `SOL-PERP` (05 §5.7). */
export const SYMBOL = /^[A-Z0-9]{1,16}$/;

export class FeedError extends Error {
  override name = "FeedError";
}

export interface RatesQuery {
  symbol: string;
  /** Inclusive bounds, unix milliseconds (the API's query unit). */
  startMs: number;
  endMs: number;
  /** At most 10,000 (05 §5.7). */
  limit: number;
}

export function ratesUrl(q: RatesQuery): string {
  if (!SYMBOL.test(q.symbol)) throw new FeedError(`bad symbol ${JSON.stringify(q.symbol)}`);
  if (!Number.isSafeInteger(q.limit) || q.limit < 1 || q.limit > 10_000) {
    throw new FeedError(`bad limit ${q.limit}`);
  }
  const p = new URLSearchParams({
    startTime: String(Math.floor(q.startMs)),
    endTime: String(Math.floor(q.endMs)),
    limit: String(q.limit),
  });
  return `${PHOENIX_API}/v1/funding/${q.symbol}/rates?${p}`;
}

/**
 * Validate a `/rates` body for `symbol`. Throws `FeedError` on any missing field, non-decimal rate,
 * wrong symbol, out-of-order timestamp, or two prints for one hour. Nothing is coerced.
 */
export function parseRates(symbol: string, raw: unknown): Print[] {
  const r = RatesResponse.safeParse(raw);
  if (!r.success) throw new FeedError(`${symbol}: invalid response: ${r.error.message}`);
  const body = r.data;
  if (body.symbol !== symbol) throw new FeedError(`asked for ${symbol}, got ${body.symbol}`);
  const out: Print[] = [];
  for (const x of body.rates) {
    const boundary = Math.floor(x.timestamp / HOUR) * HOUR;
    const prev = out.at(-1);
    if (prev !== undefined) {
      if (x.timestamp <= prev.ts) throw new FeedError(`${symbol}: timestamps not increasing`);
      if (boundary === prev.boundary) throw new FeedError(`${symbol}: two prints at ${boundary}`);
    }
    let wad: bigint;
    try {
      wad = percentToWad(x.fundingRatePercentage);
    } catch (e) {
      throw new FeedError(`${symbol}: ${(e as Error).message}`);
    }
    out.push({
      ts: x.timestamp,
      boundary,
      pct: x.fundingRatePercentage,
      wad,
      late: x.timestamp - boundary >= MATCH_WINDOW_S,
    });
  }
  return out;
}

export interface FetchOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** One request to `/v1/funding/{symbol}/rates`, validated. */
export async function fetchRates(q: RatesQuery, opts: FetchOptions = {}): Promise<Print[]> {
  const f = opts.fetch ?? fetch;
  const url = ratesUrl(q);
  let res: Response;
  try {
    res = await f(url, {
      headers: { accept: "application/json", "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      cache: "no-store",
    });
  } catch (e) {
    throw new FeedError(`${q.symbol}: request failed: ${(e as Error).message}`);
  }
  if (!res.ok) throw new FeedError(`${q.symbol}: HTTP ${res.status}`);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new FeedError(`${q.symbol}: response is not JSON`);
  }
  return parseRates(q.symbol, body);
}

export function printToJson(p: Print): PrintJson {
  return { ts: p.ts, boundary: p.boundary, pct: p.pct, wad: p.wad.toString(), late: p.late };
}
