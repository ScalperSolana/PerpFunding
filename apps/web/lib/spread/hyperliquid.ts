/**
 * Hyperliquid's settled hourly funding, from its official info API, validated at the boundary
 * (engineering-rules §4). PF-SPREAD-001 §4.3: the Hyperliquid leg is Hyperliquid's own settled
 * history for the exact coin and hour, never CoinGecko's figure (that is the cross-check).
 *
 * `POST https://api.hyperliquid.xyz/info` with `{"type":"fundingHistory","coin":"SOL",
 * "startTime":<ms>}` answers `[{coin, fundingRate, premium, time}]`, oldest first, at most 500 rows
 * (checked 2026-12-13: a 31-day request returned 500 rows ending 21 days back). `fundingRate` is a
 * decimal string, a FRACTION of notional per hour (0.0000125 = 0.00125 %/h), positive when longs
 * pay shorts; `time` is the settlement time in ms, a few ms after the hour. Read 2026-12-13
 * against Phoenix's `/rates`: the hours matched exactly (1797148800 on both).
 *
 * This module makes no request and keeps no cache (`source.ts` does).
 */

import { z } from "zod";
import {
  HOUR_S,
  LEG_GRACE_S,
  SIGN_CONVENTION,
  fractionPerIntervalToWadPerHour,
  normalizeSign,
  type LegPrint,
} from "./math.ts";

export const HYPERLIQUID_INFO = "https://api.hyperliquid.xyz/info";
/** Rows per `fundingHistory` answer at most (observed 2026-12-13). */
export const HL_PAGE_ROWS = 500;
/** Hyperliquid pays every hour on every perp (its docs, Funding). */
export const HL_INTERVAL_S = 3600;

/** The coin names this app reads. HYPE is off (PF-SPREAD-001 §1.3, §8.3). */
export const HL_COINS = ["SOL", "BTC", "ETH"] as const;
export type HlCoin = (typeof HL_COINS)[number];
export const isHlCoin = (s: string): s is HlCoin => (HL_COINS as readonly string[]).includes(s);

export function fundingHistoryBody(coin: HlCoin, startMs: number): string {
  if (!Number.isSafeInteger(startMs) || startMs < 0) throw new Error(`bad startTime ${startMs}`);
  return JSON.stringify({ type: "fundingHistory", coin, startTime: startMs });
}

const Decimal = z.string().regex(/^-?\d+(\.\d+)?$/, "not a decimal string");

const Body = z.array(
  z.object({
    coin: z.string(),
    fundingRate: Decimal,
    // Not used: a malformed premium must not take the leg down.
    premium: z.unknown(),
    time: z.number().int().positive(),
  }),
);

/** One Hyperliquid settled print. */
export interface HlPrint extends LegPrint {
  /** The API's `time`, ms. */
  timeMs: number;
  /** The API's `fundingRate`, a fraction per hour, unchanged. */
  fraction: string;
}

/** JSON form, as kept in a body. */
export interface HlPrintJson {
  timeMs: number;
  boundary: number;
  fraction: string;
  wad: string;
  late: boolean;
}

export const hlToJson = (p: HlPrint): HlPrintJson => ({
  timeMs: p.timeMs,
  boundary: p.boundary,
  fraction: p.fraction,
  wad: p.wad.toString(),
  late: p.late,
});

/**
 * Validate a `fundingHistory` answer for `coin`. Throws on any malformed row, another coin, a
 * rate with more than 18 decimals or a time that does not increase. Two rows inside one hour are
 * kept as they are: pairing marks that hour pending (never summed, never one chosen).
 */
export function parseFundingHistory(coin: HlCoin, raw: unknown): HlPrint[] {
  const r = Body.safeParse(raw);
  if (!r.success) throw new Error(`Hyperliquid ${coin}: invalid response: ${r.error.message}`);
  const out: HlPrint[] = [];
  for (const x of r.data) {
    if (x.coin !== coin) throw new Error(`Hyperliquid: asked for ${coin}, got ${x.coin}`);
    const prev = out.at(-1);
    if (prev !== undefined && x.time <= prev.timeMs) {
      throw new Error(`Hyperliquid ${coin}: times not increasing`);
    }
    const ts = Math.floor(x.time / 1000);
    const boundary = Math.floor(ts / HOUR_S) * HOUR_S;
    let wad: bigint;
    try {
      wad = normalizeSign(
        fractionPerIntervalToWadPerHour(x.fundingRate, HL_INTERVAL_S),
        SIGN_CONVENTION.hyperliquid,
      );
    } catch (e) {
      throw new Error(`Hyperliquid ${coin}: ${(e as Error).message}`);
    }
    out.push({
      timeMs: x.time,
      boundary,
      fraction: x.fundingRate,
      wad,
      observedAt: ts,
      late: ts - boundary >= LEG_GRACE_S,
    });
  }
  return out;
}
