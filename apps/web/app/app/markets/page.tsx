import { redirect } from "next/navigation";

/** Markets is the app's home at `/app` (research/p6-redesign.md §4, Q127). */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { market } = await searchParams;
  redirect(typeof market === "string" ? `/app?market=${encodeURIComponent(market)}` : "/app");
}
