/**
 * The spread markets' server half (06 §6.5 "Spread markets"; Q145): one Hyperliquid history cache
 * per server process, joined with the caches the app already has.
 *
 * Request rate (engineering-rules §7):
 * - Hyperliquid (api.hyperliquid.xyz, public, no key): `lib/spread/source.ts` states it; about
 *   one request an hour per coin (SOL, BTC, ETH), two on the first load.
 * - Phoenix: none of its own. The Phoenix leg is `marketHistory`'s cached read, the same as the
 *   Markets and Venues pages.
 * - CoinGecko: none of its own. Context and the cross-check come from the venues cache
 *   (`venuesSnapshot`), at most one `/derivatives` and one `/simple/price` call every 5 minutes.
 * A visitor never causes an outside request.
 */

import { isHlCoin } from "@/lib/spread/hyperliquid";
import {
  SPREAD_ASSETS,
  buildPrints,
  buildSpreadsSnapshot,
  type SpreadAsset,
  type SpreadPrintsBody,
  type SpreadsSnapshot,
} from "@/lib/spread/model";
import {
  createHyperliquidSource,
  type HlHistory,
  type HyperliquidSource,
} from "@/lib/spread/source";
import type { VenuesSnapshot } from "@/lib/venues/model";
import { marketHistory } from "./funding";
import { venuesSnapshot } from "./venues";

// Pinned to globalThis because Next.js may load this module once per route bundle (as funding.ts).
const KEY = Symbol.for("perpfunding.hyperliquidSource");
const g = globalThis as typeof globalThis & { [KEY]?: HyperliquidSource };
const nowS = () => Math.floor(Date.now() / 1000);

function source(): HyperliquidSource {
  return (g[KEY] ??= createHyperliquidSource({
    fetch: (input, init) => fetch(input, init),
    now: nowS,
  }));
}

async function hlHistory(asset: SpreadAsset): Promise<HlHistory> {
  if (!isHlCoin(asset)) throw new Error(`no Hyperliquid coin for ${asset}`);
  return source().history(asset);
}

/** How long a spreads read waits for the venues cache before going on without CoinGecko. */
const CG_WAIT_MS = 2_500;

async function coingecko(): Promise<VenuesSnapshot | null> {
  return Promise.race([
    venuesSnapshot().catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), CG_WAIT_MS)),
  ]);
}

/** Every spread market: both legs, the latest paired spread and CoinGecko's context. */
export async function spreadsSnapshot(): Promise<SpreadsSnapshot> {
  const [inputs, cg] = await Promise.all([
    Promise.all(
      SPREAD_ASSETS.map(async (asset) => {
        const [phoenix, hl] = await Promise.all([marketHistory(asset), hlHistory(asset)]);
        return { asset, phoenix, hl };
      }),
    ),
    coingecko(),
  ]);
  return buildSpreadsSnapshot(inputs, cg, nowS());
}

/** One market's last `hours` hourly pairs. */
export async function spreadPrints(asset: SpreadAsset, hours: number): Promise<SpreadPrintsBody> {
  const [phoenix, hl] = await Promise.all([marketHistory(asset), hlHistory(asset)]);
  return buildPrints(asset, phoenix, hl, hours, nowS());
}
