import { spreadsSnapshot } from "@/lib/server/spreads";

export const dynamic = "force-dynamic";

/**
 * Spread markets, S1 (06 §6.5 "Spread markets"; PF-SPREAD-001 §10.2): per asset (SOL, BTC, ETH),
 * Phoenix's and Hyperliquid's settled hourly prints, the newest same-hour spread "Phoenix minus
 * Hyperliquid", and CoinGecko's context and cross-check. Every rate carries unit, interval, source,
 * status, boundary, observation and fetch times and a stale flag; financial values are decimal
 * strings. Served from the shared caches (lib/server/spreads.ts states the request rate); no key
 * is in the body. Read-only: no spread market exists on-chain.
 */
export async function GET() {
  try {
    const body = await spreadsSnapshot();
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error(`spreads: snapshot failed: ${e instanceof Error ? e.message : String(e)}`);
    return Response.json(
      { error: "the server could not build the spread markets" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
