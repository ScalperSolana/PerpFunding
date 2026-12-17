import type { Metadata } from "next";
import { TRADE_MARKETS } from "@/components/trade/markets";
import { TradeTicket, type TradeInitial } from "@/components/trade/TradeTicket";
import { TradeLive } from "@/components/trade/TradeLive";
import { NETWORK } from "@/lib/chain/network";

export const metadata: Metadata = { title: "Trade" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** `?expiry=` as a unix second or a `YYYY-MM-DD` date, if it is a 00:00 UTC boundary. */
function parseExpiry(v: string | undefined): number | null {
  if (!v) return null;
  let t: number | null = null;
  if (/^\d{10}$/.test(v)) t = Number(v);
  else if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const ms = Date.parse(`${v}T00:00:00Z`);
    t = Number.isNaN(ms) ? null : ms / 1000;
  }
  return t !== null && t % 86_400 === 0 ? t : null;
}

/**
 * The Trade ticket (06 §6.5). Links from Curve and Hedge fill it with `?market=`, `?expiry=`,
 * `?side=long|short` and `?notional=` (USDC); anything invalid falls back to the defaults.
 */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = await searchParams;
  const market = one(q.market)?.toUpperCase();
  const notional = one(q.notional);
  const initial: TradeInitial = {
    market: TRADE_MARKETS.some((m) => m.symbol === market) ? market! : TRADE_MARKETS[0]!.symbol,
    side: one(q.side) === "short" ? -1n : 1n,
    notional: notional && /^\d{1,7}(\.\d{1,6})?$/.test(notional) ? notional : "1000",
    expiry: parseExpiry(one(q.expiry)),
  };
  if (NETWORK) {
    // A terminal: the market strip is the header (research/p6-redesign.md).
    return (
      <>
        <h1 className="sr-only">Trade</h1>
        <TradeLive
          initialSymbol={initial.market}
          initialSide={initial.side === -1n ? -1 : 1}
          initialNotional={initial.notional}
          initialExpiry={initial.expiry}
        />
      </>
    );
  }
  // Before launch the same terminal, on Phoenix's prints; the strip and the ticket carry the
  // indicative label (06 §6.5 "Screens before deployment").
  return (
    <>
      <h1 className="sr-only">Trade</h1>
      <TradeTicket initial={initial} />
    </>
  );
}
