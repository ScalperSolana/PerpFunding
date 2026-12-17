/**
 * Minimal JSON-RPC reads of Solana mainnet for the server routes, validated at the boundary
 * (engineering-rules §4). Read-only: nothing here builds or sends a transaction.
 *
 * The endpoint is `SOLANA_RPC_URL` from the environment when set (a keyed URL lives only there,
 * never in the repository), otherwise Solana's public mainnet endpoint. Callers state and bound
 * their own request rate.
 */

import { z } from "zod";

export const PUBLIC_MAINNET_RPC = "https://api.mainnet-beta.solana.com";

export const rpcUrl = (): string => process.env.SOLANA_RPC_URL || PUBLIC_MAINNET_RPC;

export class RpcError extends Error {
  override name = "RpcError";
}

const Envelope = z.object({
  jsonrpc: z.literal("2.0"),
  result: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
});

/** One JSON-RPC call; `result` is validated with `schema`. Errors never include the URL. */
export async function rpcCall<T>(
  method: string,
  params: unknown[],
  schema: z.ZodType<T>,
  timeoutMs = 15_000,
): Promise<T> {
  const send = () =>
    fetch(rpcUrl(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  let res: Response;
  try {
    res = await send();
  } catch (first) {
    // A read is idempotent: one retry when the connection itself failed.
    console.warn(`rpc ${method}: retrying once after: ${(first as Error).message}`);
    try {
      res = await send();
    } catch (e) {
      throw new RpcError(`${method}: request failed: ${(e as Error).message}`);
    }
  }
  if (!res.ok) throw new RpcError(`${method}: HTTP ${res.status}`);
  const env = Envelope.safeParse(await res.json().catch(() => null));
  if (!env.success) throw new RpcError(`${method}: not a JSON-RPC response`);
  if (env.data.error) throw new RpcError(`${method}: ${env.data.error.message}`);
  const out = schema.safeParse(env.data.result);
  if (!out.success) throw new RpcError(`${method}: unexpected result: ${out.error.message}`);
  return out.data;
}

/** `getAccountInfo` with base64 data: the bytes and the slot they were read at, or null. */
export async function getAccountBytes(
  address: string,
): Promise<{ slot: number; data: Uint8Array } | null> {
  const r = await rpcCall(
    "getAccountInfo",
    [address, { encoding: "base64", commitment: "confirmed" }],
    z.object({
      context: z.object({ slot: z.number().int() }),
      value: z.object({ data: z.tuple([z.string(), z.literal("base64")]) }).nullable(),
    }),
    30_000,
  );
  if (r.value === null) return null;
  return { slot: r.context.slot, data: new Uint8Array(Buffer.from(r.value.data[0], "base64")) };
}
