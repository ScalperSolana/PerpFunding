import type { Metadata } from "next";
import { LiveMarkets } from "@/components/markets/LiveMarkets";
import { Markets } from "@/components/markets/Markets";
import { PageHeader } from "@/components/ui/PageHeader";
import { NETWORK } from "@/lib/chain/network";
import { MARKETS } from "@/config/markets";
import { marketHistory } from "@/lib/server/funding";

export const metadata: Metadata = { title: "Markets" };

/** `?market=BTC` selects a market; anything else falls back to the first configured one. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { market } = await searchParams;
  const symbol = MARKETS.find((m) => m.symbol === market)?.symbol ?? MARKETS[0]!.symbol;
  const initial = await marketHistory(symbol);
  return (
    <>
      {NETWORK ? (
        <>
          <PageHeader
            compact
            title="Markets"
            lead={`Test network (${NETWORK.name}): test USDC, ${NETWORK.name === "localnet" ? "synthetic prints" : "Phoenix mainnet's prints relayed"}. Phoenix mainnet's own figures are below.`}
          />
          <LiveMarkets />
        </>
      ) : null}
      <Markets initialSymbol={symbol} initialHistory={initial} />
    </>
  );
}
