/**
 * The `/api/rpc` proxy's rules (plan/P6-live.md §3, Q119, proposed 2026-12-10): the browser reads
 * the funding network's accounts and sends the wallet's transactions through the app, so a keyed
 * provider URL never reaches it (engineering-rules §6). Only the methods the app needs pass; a
 * `getProgramAccounts` passes only for the wallet's positions (owner filter and size).
 */

import { COMPUTE_BUDGET_PROGRAM, POSITION_LEN, isLoopbackUrl, type Network } from "@funding/sdk";
import { ASSOCIATED_TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import {
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  isAddress,
} from "@solana/kit";

/** `Position.owner`'s offset: 2-byte header, bump, status, side, padding, close fee, market. */
export const POSITION_OWNER_OFFSET = 40;

export const ALLOWED = new Set([
  "getAccountInfo",
  "getMultipleAccounts",
  "getBalance",
  "getLatestBlockhash",
  "getSlot",
  "getBlockHeight",
  "getBlockTime",
  "getGenesisHash",
  "getMinimumBalanceForRentExemption",
  "getTokenAccountBalance",
  "simulateTransaction",
  "sendTransaction",
  "getSignatureStatuses",
  "getTransaction",
  "getProgramAccounts",
]);

/** Largest request body: one transaction is at most 1,232 bytes, base64 about 1.7 kB. */
export const MAX_BODY = 16_384;

export interface RpcRequest {
  jsonrpc: "2.0";
  id: number | string;
  method: string;
  params?: unknown[];
}

/** The programs a transaction from the app calls besides the funding program (review L10). */
const SEND_PROGRAMS: ReadonlySet<string> = new Set([
  COMPUTE_BUDGET_PROGRAM,
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
]);

/**
 * Null when a transaction sent or simulated through the proxy is one the app builds: base64, and
 * every instruction calls the funding program, the Compute Budget program or the Associated
 * Token program (the idempotent USDC account creation), with at least one funding instruction.
 * The proxy is not a relay for other programs on the app's provider key (review L10). A
 * program address is always a static key of the message, so lookup tables cannot hide one.
 */
export function transactionRefusal(
  tx: unknown,
  cfg: unknown,
  programId: string,
  extra: ReadonlySet<string> = new Set(),
): string | null {
  if (typeof tx !== "string") return "the transaction must be a string";
  if ((cfg as { encoding?: unknown } | undefined)?.encoding !== "base64")
    return "transactions must be base64";
  let programs: (string | undefined)[];
  try {
    const { messageBytes } = getTransactionDecoder().decode(getBase64Encoder().encode(tx));
    const msg = getCompiledTransactionMessageDecoder().decode(messageBytes);
    // The app sends version 0 messages; other layouts are not read here, so they do not pass.
    if (!("instructions" in msg)) return "unsupported transaction version";
    programs = msg.instructions.map((i) => msg.staticAccounts[i.programAddressIndex]);
  } catch {
    return "not a transaction";
  }
  if (
    programs.some(
      (p) => p === undefined || (p !== programId && !SEND_PROGRAMS.has(p) && !extra.has(p)),
    )
  ) {
    return "transactions may call only the funding program";
  }
  if (!programs.includes(programId)) return "transactions must call the funding program";
  return null;
}

/** Null when the request may pass, else the reason it may not. */
/**
 * Programs a wallet adds to the transactions it signs (for example a guard program), from
 * RPC_EXTRA_PROGRAMS, comma-separated addresses; empty by default (deploy/README.md).
 */
export function extraPrograms(env: string | undefined): ReadonlySet<string> {
  return new Set(
    (env ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s) => isAddress(s)),
  );
}

export function refusal(
  req: unknown,
  programId: string,
  extra: ReadonlySet<string> = new Set(),
): string | null {
  if (typeof req !== "object" || req === null || Array.isArray(req)) return "one request per call";
  const r = req as Partial<RpcRequest>;
  if (r.jsonrpc !== "2.0" || typeof r.method !== "string") return "not a JSON-RPC 2.0 request";
  if (!ALLOWED.has(r.method)) return `method not allowed: ${r.method}`;
  if (r.params !== undefined && !Array.isArray(r.params)) return "params must be an array";
  if (r.method === "sendTransaction" || r.method === "simulateTransaction") {
    const why = transactionRefusal(r.params?.[0], r.params?.[1], programId, extra);
    if (why) return `${r.method}: ${why}`;
  }
  if (r.method === "getMultipleAccounts") {
    const keys = r.params?.[0];
    if (!Array.isArray(keys) || keys.length > 32) return "getMultipleAccounts: at most 32 keys";
  }
  if (r.method === "getProgramAccounts") {
    if (r.params?.[0] !== programId) return "getProgramAccounts: only the funding program";
    const cfg = r.params?.[1] as { filters?: unknown } | undefined;
    const filters = Array.isArray(cfg?.filters) ? (cfg.filters as unknown[]) : [];
    const size = filters.some((f) => (f as { dataSize?: unknown }).dataSize === POSITION_LEN);
    // The owner must be a whole address (review L10): an empty or partial prefix would scan
    // every position of the program.
    const owner = filters.some((f) => {
      const m = (f as { memcmp?: { offset?: unknown; bytes?: unknown; encoding?: unknown } })
        .memcmp;
      return (
        m?.offset === POSITION_OWNER_OFFSET &&
        typeof m.bytes === "string" &&
        isAddress(m.bytes) &&
        (m.encoding === undefined || m.encoding === "base58")
      );
    });
    if (!size || !owner) return "getProgramAccounts: only positions by owner";
  }
  return null;
}

/** A fixed-window counter per client key. */
export class RateLimit {
  readonly #hits = new Map<string, { start: number; n: number }>();
  constructor(
    readonly limit: number,
    readonly windowMs: number,
  ) {}

  /** Counts one request; false when `key` is over its limit in the current window. */
  take(key: string, now = Date.now()): boolean {
    const h = this.#hits.get(key);
    if (!h || now - h.start >= this.windowMs) {
      this.#hits.set(key, { start: now, n: 1 });
      if (this.#hits.size > 10_000) this.#sweep(now);
      return true;
    }
    h.n++;
    return h.n <= this.limit;
  }

  #sweep(now: number) {
    for (const [k, h] of this.#hits) if (now - h.start >= this.windowMs) this.#hits.delete(k);
  }
}

/**
 * The upstream RPC of the proxy, or null when there is none to use. On localnet only a loopback
 * URL is accepted (Q118), whatever `FUNDING_RPC_URL` says, so a localnet build can never be
 * pointed at a public cluster; it defaults to Surfpool's port. The browser's genesis check then
 * refuses mainnet's and devnet's hashes (`acceptsGenesis`).
 */
export function upstreamFor(
  network: Pick<Network, "name"> | null,
  configured: string | undefined,
): string | null {
  if (!network) return null;
  if (network.name === "localnet") {
    const url = configured || "http://127.0.0.1:8899";
    return isLoopbackUrl(url) ? url : null;
  }
  return configured || null;
}

/**
 * The client's IP for rate limits. Behind the reverse proxy, which appends the address it saw
 * to `X-Forwarded-For`, only the last `hops` entries are trustworthy: the first ones are
 * whatever the client sent. With no header (a direct loopback request) the key is "local".
 */
export function clientIp(forwardedFor: string | null, hops = 1): string {
  if (!forwardedFor) return "local";
  const parts = forwardedFor
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return "local";
  return parts[Math.max(0, parts.length - Math.max(1, hops))]!;
}

/** `TRUSTED_PROXY_HOPS` (default 1): reverse proxies in front of the app that append the header. */
export const proxyHops = () => {
  const n = Number(process.env.TRUSTED_PROXY_HOPS ?? "1");
  return Number.isInteger(n) && n >= 1 && n <= 4 ? n : 1;
};
