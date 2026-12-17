import { isAddress } from "@solana/kit";
import { hedgeFor } from "@/lib/server/hedge";

export const dynamic = "force-dynamic";

/**
 * A Phoenix authority's perp positions with each market's mark (06 §6.6). Read-only: it never
 * signs, changes or controls a Phoenix position. Integers are decimal strings.
 */
export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address")?.trim() ?? "";
  if (!isAddress(address)) {
    return Response.json({ error: "Not a Solana address" }, { status: 400 });
  }
  try {
    const body = await hedgeFor(address);
    return Response.json(body, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    return Response.json({ error: `Could not read Phoenix: ${error}` }, { status: 502 });
  }
}
