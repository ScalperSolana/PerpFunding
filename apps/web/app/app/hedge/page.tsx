import type { Metadata } from "next";
import { Hedge } from "@/components/hedge/Hedge";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = { title: "Hedge" };

/** The Hedge calculator (06 §6.6). `?address=` reads that Phoenix authority on load. */
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = await searchParams;
  const a = Array.isArray(q.address) ? q.address[0] : q.address;
  return (
    <>
      <PageHeader
        compact
        title="Hedge"
        lead="Read a Phoenix account: see what each perp pays or receives in funding every hour, and the swap that would fix it to a rate until an expiry."
      />
      <Hedge initialAddress={a?.trim() || null} />
    </>
  );
}
