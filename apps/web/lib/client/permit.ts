"use client";

import { decodePermit, permitAddress } from "@funding/sdk";
import type { Address, Rpc, SolanaRpcApi } from "@solana/kit";
import { useEffect, useState } from "react";
import { useChain, type MarketView } from "@/lib/client/chain";
import { POSITIONS_CHANGED } from "@/lib/client/events";
import { needsPermit, type PermitRead, type WalletPermit } from "@/lib/permit";

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The `Permit` of `wallet` on `market` (09 §9.1), read now; `bits` null when it has none. */
export async function readPermit(
  rpc: Rpc<SolanaRpcApi>,
  programId: Address,
  market: Address,
  wallet: Address,
): Promise<WalletPermit> {
  const address = await permitAddress(programId, market, wallet);
  const r = await rpc
    .getAccountInfo(address, { encoding: "base64", commitment: "confirmed" })
    .send();
  return { address, bits: r.value ? decodePermit(b64(r.value.data[0])).bits : null };
}

/**
 * The connected wallet's permit on a permissioned market (plan/P6-live.md §3 "Read"), re-read
 * with every poll of the chain, so a permit granted while the page is open shows within one poll,
 * and after a transaction. `needed` is false on a market that is not permissioned; nothing is
 * read then. `permit` is undefined until the first read; `failed` says the latest read failed
 * (the last read is kept, and the caller keeps Open and Deposit off, as for the LP position).
 */
export function useWalletPermit(owner: string | null, view: MarketView | null): PermitRead {
  const { network, rpc, snapshot } = useChain();
  const needed = !!view?.market && needsPermit(view.market);
  const market = view?.address ?? null;
  const key = `${owner}:${market}`;
  const [state, setState] = useState<{
    key: string;
    permit: WalletPermit | undefined;
    failed: boolean;
  } | null>(null);
  const slot = snapshot?.slot;
  useEffect(() => {
    if (!network || !rpc || !needed || !owner || !market) return;
    let alive = true;
    const read = () =>
      readPermit(rpc, network.programId, market, owner as Address).then(
        (permit) => {
          if (alive) setState({ key, permit, failed: false });
        },
        () => {
          if (alive) {
            setState((s) => ({ key, permit: s?.key === key ? s.permit : undefined, failed: true }));
          }
        },
      );
    void read();
    const onChange = () => void read();
    window.addEventListener(POSITIONS_CHANGED, onChange);
    return () => {
      alive = false;
      window.removeEventListener(POSITIONS_CHANGED, onChange);
    };
  }, [network, rpc, needed, owner, market, key, slot]);
  const mine = state && state.key === key ? state : null;
  return {
    needed,
    permit: needed ? mine?.permit : undefined,
    failed: needed && (mine?.failed ?? false),
  };
}
