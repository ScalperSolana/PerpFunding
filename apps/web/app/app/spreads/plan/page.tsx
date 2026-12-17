import { redirect } from "next/navigation";

/** The planner moved to Arbitrage (Q145 (h)); old links land there. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { market } = await searchParams;
  const m = typeof market === "string" && /^[A-Z]{2,5}$/.test(market) ? market : "SOL";
  redirect(`/app/arbitrage?market=${m}&pair=phoenix-hyperliquid`);
}
