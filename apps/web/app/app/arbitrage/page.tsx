import type { Metadata } from "next";
import { Arbitrage } from "@/components/spread/Arbitrage";
import { venuesRaw } from "@/lib/server/venues";
import { buildPairsBody, type PairsBody } from "@/lib/spread/cg";
import { parsePairKey } from "@/lib/spread/pairs";

export const metadata: Metadata = { title: "Arbitrage" };

/** How long the first render waits for the venues cache; after that the browser asks for it. */
const FIRST_RENDER_WAIT_MS = 2_500;
const ASSETS = ["SOL", "BTC", "ETH", "HYPE"];

function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    p.catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), ms)),
  ]);
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Arbitrage (06 §6.5 "Spread and arbitrage"; Q145 (h)): every CoinGecko venue pair of one asset
 * ranked by its funding gap, and the planner for the pair picked. `?market=SOL&pair=phoenix-okx`.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = await searchParams;
  const market = one(q.market);
  const asset = ASSETS.find((a) => a === market) ?? "SOL";
  const raw = await within(venuesRaw(), FIRST_RENDER_WAIT_MS);
  const initial: PairsBody | null = raw ? buildPairsBody(raw, Math.floor(Date.now() / 1000)) : null;
  return (
    <Arbitrage initial={initial} initialAsset={asset} initialPair={parsePairKey(one(q.pair))} />
  );
}
