"use client";

import { POSITIONS_CHANGED } from "@/lib/client/events";
import { associatedTokenAddress, decodeTokenAccount } from "@funding/sdk";
import type { Address } from "@solana/kit";
import { useCallback, useEffect, useState } from "react";
import { useChain } from "@/lib/client/chain";

export interface Balances {
  lamports: bigint;
  /** Test USDC in the wallet's associated account; null when the account does not exist. */
  usdcAtoms: bigint | null;
}

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** SOL and test USDC of `owner` on the funding network, every 10 seconds and on `refresh`. */
export function useBalances(owner: string | null): {
  balances: Balances | null;
  error: string | null;
  refresh: () => void;
} {
  const { network, rpc } = useChain();
  const [balances, setBalances] = useState<Balances | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!network || !rpc || !owner) return;
    let alive = true;
    const read = async () => {
      try {
        const ata = await associatedTokenAddress(owner as Address, network.usdcMint);
        const res = await rpc
          .getMultipleAccounts([owner as Address, ata], {
            encoding: "base64",
            commitment: "confirmed",
          })
          .send();
        const [w, t] = res.value;
        if (!alive) return;
        setBalances({
          lamports: w ? w.lamports : 0n,
          usdcAtoms: t ? decodeTokenAccount(b64(t.data[0])).amount : null,
        });
        setError(null);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
    };
    void read();
    const id = setInterval(read, 10_000);
    const onChange = () => void read();
    window.addEventListener(POSITIONS_CHANGED, onChange);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener(POSITIONS_CHANGED, onChange);
    };
  }, [network, rpc, owner, tick]);
  return { balances: owner ? balances : null, error, refresh };
}
