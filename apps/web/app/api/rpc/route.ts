import { NETWORK } from "@/lib/chain/network";
import { allowedOrigins, crossSiteRefusal, ipBucket, readCapped } from "@/lib/server/guard";
import {
  MAX_BODY,
  RateLimit,
  clientIp,
  extraPrograms,
  proxyHops,
  refusal,
  upstreamFor,
} from "@/lib/server/rpcProxy";

/**
 * JSON-RPC proxy to the funding network (plan/P6-live.md §3, Q119). The upstream URL is
 * `FUNDING_RPC_URL` (server only, may carry a key, never logged or returned); on localnet only a
 * loopback URL is used, Surfpool's by default (Q118). The reverse proxy also limits this route.
 */

export const dynamic = "force-dynamic";

const limit = new RateLimit(120, 10_000);
const EXTRA = extraPrograms(process.env.RPC_EXTRA_PROGRAMS);

const err = (id: unknown, code: number, message: string, status = 400) =>
  Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status });

export async function POST(req: Request) {
  const url = upstreamFor(NETWORK, process.env.FUNDING_RPC_URL);
  if (!NETWORK || !url) return err(null, -32601, "no funding network is configured", 503);
  const cross = crossSiteRefusal(req.headers, allowedOrigins(req));
  if (cross) return err(null, -32600, cross, 403);
  const ip = ipBucket(clientIp(req.headers.get("x-forwarded-for"), proxyHops()));
  if (!limit.take(ip)) return err(null, -32005, "too many requests, slow down", 429);

  const text = await readCapped(req, MAX_BODY);
  if (text === null) return err(null, -32600, "request too large", 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return err(null, -32700, "parse error");
  }
  const why = refusal(body, NETWORK.programId, EXTRA);
  if (why) return err((body as { id?: unknown })?.id, -32601, why, 403);

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // The request as validated, not the raw text (a duplicate key would parse differently).
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    return new Response(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  } catch {
    return err((body as { id?: unknown }).id, -32603, "the network did not answer", 502);
  }
}
