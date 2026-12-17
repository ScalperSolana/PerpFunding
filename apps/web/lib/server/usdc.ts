/**
 * A wallet's USDC balance on Solana mainnet: the sum over its token accounts for the standard
 * USDC mint (05 §5.2), read with `getTokenAccountsByOwner`. Display only.
 *
 * Request rate: at most one RPC request per owner every 30 s; at most 256 owners cached.
 */

import { z } from "zod";
import { rpcCall } from "./rpc";

/** 05 §5.2 [V]: legacy SPL Token mint. */
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const TTL_MS = 30_000;
const MAX = 256;

const Result = z.object({
  context: z.object({ slot: z.number().int() }),
  value: z.array(
    z.object({
      account: z.object({
        data: z.object({
          parsed: z.object({
            info: z.object({
              mint: z.literal(USDC_MINT),
              tokenAmount: z.object({ amount: z.string().regex(/^\d+$/), decimals: z.literal(6) }),
            }),
          }),
        }),
      }),
    }),
  ),
});

export interface UsdcBalance {
  owner: string;
  /** Atoms, decimal string. */
  atoms: string;
  accounts: number;
  slot: number;
}

const KEY = Symbol.for("perpfunding.usdcCache");
const g = globalThis as typeof globalThis & {
  [KEY]?: Map<string, { at: number; value: Promise<UsdcBalance> }>;
};
const cache = (g[KEY] ??= new Map());

async function load(owner: string): Promise<UsdcBalance> {
  const r = await rpcCall(
    "getTokenAccountsByOwner",
    [owner, { mint: USDC_MINT }, { encoding: "jsonParsed", commitment: "confirmed" }],
    Result,
  );
  const atoms = r.value.reduce(
    (s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount),
    0n,
  );
  return { owner, atoms: atoms.toString(), accounts: r.value.length, slot: r.context.slot };
}

export function usdcBalance(owner: string): Promise<UsdcBalance> {
  const now = Date.now();
  const hit = cache.get(owner);
  if (hit && now - hit.at < TTL_MS) return hit.value;
  const value = load(owner);
  value.catch(() => {
    if (cache.get(owner)?.value === value) cache.delete(owner);
  });
  cache.set(owner, { at: now, value });
  if (cache.size > MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return value;
}
