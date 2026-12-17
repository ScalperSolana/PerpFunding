import { MARKETS } from "@/config/markets";
import { marketHistory } from "@/lib/server/funding";

export const dynamic = "force-dynamic";

/**
 * One market's Phoenix hourly prints for the last 31 days, oldest first: `?symbol=SOL`.
 * "Phoenix, external" (06 §6.5). Served from the shared cache; never an extra request to Phoenix.
 */
export async function GET(req: Request) {
  const symbol = new URL(req.url).searchParams.get("symbol") ?? "";
  if (!MARKETS.some((m) => m.symbol === symbol)) {
    return Response.json({ error: "unknown symbol" }, { status: 404 });
  }
  const body = await marketHistory(symbol);
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
