import type { Metadata } from "next";
import { Pool } from "@/components/pool/Pool";
import { PoolLive } from "@/components/pool/PoolLive";
import { PageHeader } from "@/components/ui/PageHeader";
import { NETWORK } from "@/lib/chain/network";

export const metadata: Metadata = { title: "Pool" };

export default function Page() {
  return (
    <>
      <PageHeader
        compact
        title="Pool"
        lead="Each market's USDC pool is the counterparty to every position. LP deposits are at risk: the pool can lose."
      />
      {NETWORK ? <PoolLive /> : <Pool />}
    </>
  );
}
