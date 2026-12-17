import type { Metadata } from "next";
import { Venues } from "@/components/venues/Venues";
import { MARKETS } from "@/config/markets";
import { marketHistory } from "@/lib/server/funding";
import { venuesSnapshot } from "@/lib/server/venues";
import type { VenuesSnapshot } from "@/lib/venues/model";
import { defaultMarket } from "@/lib/venues/view";

export const metadata: Metadata = { title: "Across venues" };

/** How long the first render waits for the venues cache; after that the browser asks for it. */
const FIRST_RENDER_WAIT_MS = 2_500;

function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    p.catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), ms)),
  ]);
}

/**
 * "Funding across venues" (06 §6.5; Q143). `?market=BTC` selects a market; without
 * it the page opens on the market whose widest gap between Phoenix and a venue is largest now.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { market } = await searchParams;
  const named = MARKETS.find((m) => m.symbol === market)?.symbol;
  const initial: VenuesSnapshot | null = await within(venuesSnapshot(), FIRST_RENDER_WAIT_MS);
  const symbol =
    named ?? (initial ? defaultMarket(initial.markets, MARKETS[0]!.symbol) : MARKETS[0]!.symbol);
  const history = await marketHistory(symbol);
  return (
    <Venues
      initial={initial}
      initialSymbol={symbol}
      initialHistory={history}
      defaulted={named === undefined}
    />
  );
}
