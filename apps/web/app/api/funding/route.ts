import { fundingSnapshot } from "@/lib/server/funding";

export const dynamic = "force-dynamic";

/**
 * Phoenix's published hourly funding for the configured markets: the last print, 24 h, 7 d and
 * 30 d means, and the last 168 prints. "Phoenix, external" (06 §6.5): no rate here is applied by
 * this protocol. WAD values are decimal strings.
 */
export async function GET() {
  const body = await fundingSnapshot();
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
