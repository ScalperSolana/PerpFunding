import { NETWORK } from "@/lib/chain/network";

/**
 * Read-only pass-through to the funding API (`packages/api`, 06 §6.4; plan/P6-live.md task 3):
 * `GET /api/v1/<path>` is `GET <FUNDING_API_URL>/v1/<path>`, so the browser reads the indexer
 * from the app's own origin. GET only; the API has no write endpoint and holds no key.
 * `FUNDING_API_URL` defaults to the API unit's loopback port.
 */

export const dynamic = "force-dynamic";

const apiUrl = () => (process.env.FUNDING_API_URL || "http://127.0.0.1:8090").replace(/\/$/, "");

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (!NETWORK) return Response.json({ error: "no funding network is configured" }, { status: 503 });
  const { path } = await ctx.params;
  if (path.some((p) => p === ".." || p === "." || p.includes("/"))) {
    return Response.json({ error: "bad path" }, { status: 400 });
  }
  const query = new URL(req.url).search;
  try {
    const res = await fetch(`${apiUrl()}/v1/${path.map(encodeURIComponent).join("/")}${query}`, {
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    return new Response(await res.text(), {
      status: res.status,
      headers: {
        "content-type": res.headers.get("content-type") ?? "application/json",
        "cache-control": res.headers.get("cache-control") ?? "no-store",
      },
    });
  } catch {
    return Response.json({ error: "the funding API did not answer" }, { status: 502 });
  }
}
