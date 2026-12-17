import { venuesFallback, venuesSnapshot } from "@/lib/server/venues";
import type { VenuesSnapshot } from "@/lib/venues/model";

export const dynamic = "force-dynamic";

/**
 * "Funding across venues" for every market: Phoenix's last applied print ("Phoenix, external",
 * 06 §6.5) and six other venues' funding from CoinGecko, each normalised to a fraction of notional
 * per hour. Served from the shared cache (lib/server/venues.ts states its request rate); a visitor
 * never causes a request to CoinGecko or a venue. WAD values are decimal strings; the browser
 * validates the body with lib/venues/schema.ts. The CoinGecko key is never in the body. If the
 * table cannot be built, the body still carries Phoenix's rows, with the venues marked unavailable.
 */
export async function GET() {
  let body: VenuesSnapshot;
  try {
    body = await venuesSnapshot();
  } catch (e) {
    console.error(`venues: snapshot failed: ${e instanceof Error ? e.message : String(e)}`);
    body = await venuesFallback("the server could not build the venue table");
  }
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
