import { DEFAULTS } from "@funding/quant/params";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Curve } from "@/components/curve/Curve";
import { CURVE_MARKETS, USDC, parseUsdc, usdcText } from "@/components/curve/notional";
import { NETWORK } from "@/lib/chain/network";
import { marketHistory } from "@/lib/server/funding";

export const metadata: Metadata = { title: "Curve" };

/** `?market=BTC&notional=2500` preselect the market and the size. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { market, notional } = await searchParams;
  // On a test network the live curve is the Curve tab of Trade (Q127).
  if (NETWORK) redirect(`/app/trade${typeof market === "string" ? `?market=${encodeURIComponent(market)}` : ""}`);
  const symbol = CURVE_MARKETS.find((m) => m.symbol === market)?.symbol ?? CURVE_MARKETS[0]!.symbol;
  const n = typeof notional === "string" ? parseUsdc(notional) : null;
  const size =
    n !== null && n >= DEFAULTS.minNotional && n <= DEFAULTS.maxNotional ? n : 1_000n * USDC;
  const initial = await marketHistory(symbol);
  return (
    <Curve
      initialSymbol={symbol}
      initialNotional={usdcText(size, false)}
      initialHistory={initial}
    />
  );
}
