import type { Metadata } from "next";
import { Carry } from "@/components/carry/Carry";
import { MARKETS } from "@/config/markets";
import { venuesSnapshot } from "@/lib/server/venues";
import type { VenuesSnapshot } from "@/lib/venues/model";

export const metadata: Metadata = { title: "Fixed carry" };

/** How long the first render waits for the venues cache; after that the browser asks for it. */
const FIRST_RENDER_WAIT_MS = 2_500;

function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    p.catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), ms)),
  ]);
}

/**
 * "Fixed carry" (06 §6.5; Q144): spot bought, the Phoenix perp shorted, and its funding locked
 * with Short Floating to an expiry. `?market=ETH` selects a market; SOL otherwise. Spot and basis
 * come from the venues cache (CoinGecko, server only); the quote from the program's own code in
 * the browser.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { market } = await searchParams;
  const symbol =
    MARKETS.find((m) => m.mvp && m.symbol === market)?.symbol ?? MARKETS.find((m) => m.mvp)!.symbol;
  const initial: VenuesSnapshot | null = await within(venuesSnapshot(), FIRST_RENDER_WAIT_MS);
  return <Carry initial={initial} initialSymbol={symbol} />;
}
