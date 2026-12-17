import { isAddress } from "@solana/kit";
import { usdcBalance } from "@/lib/server/usdc";

export const dynamic = "force-dynamic";

/** A wallet's USDC balance on Solana mainnet, in atoms (a decimal string). Display only. */
export async function GET(req: Request) {
  const owner = new URL(req.url).searchParams.get("owner")?.trim() ?? "";
  if (!isAddress(owner)) return Response.json({ error: "Not a Solana address" }, { status: 400 });
  try {
    return Response.json(await usdcBalance(owner), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    return Response.json({ error: `Could not read the balance: ${error}` }, { status: 502 });
  }
}
