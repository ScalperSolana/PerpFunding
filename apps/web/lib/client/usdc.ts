"use client";

import { useEffect, useState } from "react";
import { z } from "zod";

const Body = z.object({ atoms: z.string().regex(/^\d+$/), slot: z.number().int() });

export type UsdcState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ok"; atoms: bigint; slot: number }
  | { kind: "error"; error: string };

/**
 * The wallet's USDC balance on Solana mainnet, from `/api/usdc` (display only). Read once per
 * address; the server caches it for 30 s.
 */
export function useUsdcBalance(address: string | null): UsdcState {
  const [state, setState] = useState<UsdcState>({ kind: "idle" });
  useEffect(() => {
    if (!address) return;
    let alive = true;
    // A new address starts a new read; the previous result is dropped.
    queueMicrotask(() => alive && setState({ kind: "loading" }));
    fetch(`/api/usdc?owner=${encodeURIComponent(address)}`, { cache: "no-store" })
      .then(async (res) => {
        const json: unknown = await res.json();
        if (!res.ok) throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`);
        const b = Body.parse(json);
        if (alive) setState({ kind: "ok", atoms: BigInt(b.atoms), slot: b.slot });
      })
      .catch((e: unknown) => {
        if (alive) setState({ kind: "error", error: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      alive = false;
    };
  }, [address]);
  return address ? state : { kind: "idle" };
}
