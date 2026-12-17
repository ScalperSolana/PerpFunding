import type { Metadata } from "next";
import { Positions } from "@/components/positions/Positions";
import { PositionsLive } from "@/components/positions/PositionsLive";
import { PageHeader } from "@/components/ui/PageHeader";
import { NETWORK } from "@/lib/chain/network";

export const metadata: Metadata = { title: "Positions" };

export default function Page() {
  return (
    <>
      <PageHeader
        compact
        title="Positions"
        lead="Your positions: accrued profit and loss from applied prints, the estimated value of the remaining hours, margin and distance to liquidation."
      />
      {NETWORK ? <PositionsLive /> : <Positions />}
    </>
  );
}
