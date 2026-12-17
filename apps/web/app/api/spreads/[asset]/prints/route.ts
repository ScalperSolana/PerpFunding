import { spreadPrints } from "@/lib/server/spreads";
import { isSpreadAsset, parseHours } from "@/lib/spread/model";

export const dynamic = "force-dynamic";

/**
 * One spread market's hourly history (PF-SPREAD-001 §10.2 `/prints`): `?hours=` from 1 to 720
 * (default 168), one row per UTC hour to the current one, both legs and the spread; a missing leg
 * leaves the hour pending, never zero. `asset` is SOL, BTC or ETH; anything else is a 404 and
 * never reaches Hyperliquid.
 */
export async function GET(req: Request, ctx: { params: Promise<{ asset: string }> }) {
  const { asset } = await ctx.params;
  const a = asset.toUpperCase();
  if (!isSpreadAsset(a)) {
    return Response.json(
      { error: `no spread market for ${JSON.stringify(asset).slice(0, 40)}` },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }
  const hours = parseHours(new URL(req.url).searchParams.get("hours"));
  try {
    const body = await spreadPrints(a, hours);
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error(`spreads: ${a} prints failed: ${e instanceof Error ? e.message : String(e)}`);
    return Response.json(
      { error: "the server could not build the spread history" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
