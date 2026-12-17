/**
 * Request guards for the app's POST routes (`/api/rpc`, `/api/faucet`; review H1, M4).
 *
 * - Same origin: a browser marks every request with `Sec-Fetch-Site` and a POST with `Origin`.
 *   A request another site's page makes from a visitor's browser says `cross-site` (or carries
 *   that site's origin) and is refused, so no page can spend the faucet or the RPC budget with
 *   its visitors' browsers. A client that sends neither header is not a browser; the rate
 *   limits are what bound it.
 * - JSON only: `content-type: application/json`. A `text/plain` POST is a CORS "simple
 *   request" that a browser sends cross-site without a preflight.
 * - Body size: refused from `Content-Length` before reading, and read as a stream that stops at
 *   the cap, so a huge body is never buffered.
 */

/**
 * The app's own origins (review 2, R2-M3): `APP_ORIGIN`, a comma-separated list of the public
 * URLs (the apex and www, for example), when set. Unset, the request's own host and scheme as
 * the reverse proxy states them (`X-Forwarded-Host` or `Host`, and `X-Forwarded-Proto`), which
 * is trustworthy only because the app listens on loopback behind that proxy (review M5); the
 * proxy must pass `Host` and `X-Forwarded-Proto` (deploy/README.md), or every POST from the
 * app's own pages is refused. Set `APP_ORIGIN` in production.
 */
export function allowedOrigins(req: Request, configured = process.env.APP_ORIGIN): string[] {
  const list = (configured ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter((o) => o !== "");
  if (list.length > 0) return list;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!host) return [];
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  return [`${proto}://${host}`];
}

/** Null when the request may pass, else why not (`Sec-Fetch-Site`, `Origin`, content type). */
export function crossSiteRefusal(
  headers: { get(name: string): string | null },
  allowed: string | readonly string[] | null,
): string | null {
  const origins = allowed === null ? [] : typeof allowed === "string" ? [allowed] : allowed;
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return "cross-site request";
  const origin = headers.get("origin");
  if (origin !== null && !origins.includes(origin)) return "cross-origin request";
  const type = headers.get("content-type") ?? "";
  if (!/^application\/json(\s*;|$)/i.test(type.trim()))
    return "content-type must be application/json";
  return null;
}

/**
 * The body as text, or null when it is larger than `max` bytes: refused from `Content-Length`
 * before reading, then counted while streaming (a missing or false length is not trusted).
 */
export async function readCapped(req: Request, max: number): Promise<string | null> {
  const declared = req.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > max)) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/**
 * A rate-limit key for an IP: an IPv6 address by its /64 (one host or site usually holds a
 * whole /64, so per-address keys would give it 2^64 of them); IPv4 and anything else as is.
 */
export function ipBucket(ip: string): string {
  const v = ip
    .trim()
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "");
  if (!v.includes(":")) return v;
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(v)) return v.slice(7); // IPv4-mapped
  const [head, tail] = v.split("::") as [string, string | undefined];
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const fill =
    tail !== undefined ? Array(Math.max(0, 8 - left.length - right.length)).fill("0") : [];
  const groups = [...left, ...fill, ...right]
    .slice(0, 4)
    .map((g) => (g || "0").toLowerCase().replace(/^0+(?=.)/, ""));
  return `${groups.join(":")}::/64`;
}
