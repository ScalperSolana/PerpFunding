import { NETWORK } from "@/lib/chain/network";
import { allowedOrigins, crossSiteRefusal, ipBucket, readCapped } from "@/lib/server/guard";
import { clientIp, proxyHops } from "@/lib/server/rpcProxy";

/**
 * Forwards a faucet request to the `funding-faucet` unit (plan/P6-live.md §5, Q120). The app
 * holds no key (06 §6.5): the faucet signs in its own process. Test networks only.
 */

export const dynamic = "force-dynamic";

const faucetUrl = () => process.env.FAUCET_URL || "http://127.0.0.1:9340";

export async function POST(req: Request) {
  if (!NETWORK || (NETWORK.name !== "localnet" && NETWORK.name !== "devnet")) {
    return Response.json({ error: "There is no faucet on this network." }, { status: 404 });
  }
  // Only this app's own pages may ask (review H1): no other site can spend the faucet through
  // its visitors' browsers.
  const cross = crossSiteRefusal(req.headers, allowedOrigins(req));
  if (cross) return Response.json({ error: "Ask from the app's Wallet page." }, { status: 403 });
  const text = await readCapped(req, 1024);
  if (text === null) return Response.json({ error: "Request too large." }, { status: 413 });
  let wallet: unknown;
  try {
    ({ wallet } = JSON.parse(text) as { wallet?: unknown });
  } catch {
    return Response.json({ error: "Not JSON." }, { status: 400 });
  }
  if (typeof wallet !== "string" || wallet.length > 64) {
    return Response.json({ error: "Not a Solana address." }, { status: 400 });
  }
  const ip = ipBucket(clientIp(req.headers.get("x-forwarded-for"), proxyHops()));
  try {
    const res = await fetch(`${faucetUrl()}/grant`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet, ip }),
      signal: AbortSignal.timeout(90_000),
      cache: "no-store",
    });
    return new Response(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  } catch {
    return Response.json(
      { error: "The faucet is not answering. Try again in a minute." },
      { status: 503 },
    );
  }
}

/** `GET /api/faucet?wallet=`: whether the faucet would refuse this wallet now, and for how long. */
export async function GET(req: Request) {
  if (!NETWORK || (NETWORK.name !== "localnet" && NETWORK.name !== "devnet")) {
    return Response.json({ error: "There is no faucet on this network." }, { status: 404 });
  }
  const wallet = new URL(req.url).searchParams.get("wallet") ?? "";
  if (wallet.length === 0 || wallet.length > 64) return Response.json({ error: "Not a Solana address." }, { status: 400 });
  const ip = ipBucket(clientIp(req.headers.get("x-forwarded-for"), proxyHops()));
  try {
    const q = new URLSearchParams({ wallet, ip });
    const res = await fetch(`${faucetUrl()}/status?${q}`, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
    return new Response(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  } catch {
    return Response.json({ error: "The faucet is not answering." }, { status: 503 });
  }
}
