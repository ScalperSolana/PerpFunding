import { venuesRaw } from "@/lib/server/venues";
import { buildPairsBody } from "@/lib/spread/cg";

export const dynamic = "force-dynamic";

/**
 * Every whitelisted venue's funding per asset as CoinGecko's `/derivatives` reports it (Phoenix's
 * CoinGecko row included, the hour in progress), normalised to WAD per hour, for the Spread and
 * Arbitrage pages (06 §6.5 "Spread and arbitrage"; Q145 (h)). From the venues cache: no request of
 * its own, no key in the body. Rates are decimal strings; each leg names its rate kind and interval.
 */
export async function GET() {
  try {
    const body = buildPairsBody(await venuesRaw(), Math.floor(Date.now() / 1000));
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error(`pairs: failed: ${e instanceof Error ? e.message : String(e)}`);
    return Response.json(
      { error: "the server could not read the venues" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
