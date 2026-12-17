import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { ConnectionBanner } from "@/components/wallet/ConnectionBanner";
import { PendingTxs } from "@/components/wallet/PendingTxs";
import { ChainProvider } from "@/lib/client/chain";
import { FundingProvider } from "@/lib/client/funding";
import { WalletProvider } from "@/lib/client/wallet";
import { fundingSnapshot } from "@/lib/server/funding";

// Rendered per request from the shared server cache: never prerendered with build-time numbers.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "App", template: "%s · PerpFunding" },
};

export default async function AppLayout({ children }: { children: ReactNode }) {
  const initial = await fundingSnapshot();
  return (
    <FundingProvider initial={initial}>
      <ChainProvider>
        <WalletProvider>
          <AppShell>
            <ConnectionBanner />
            <PendingTxs />
            {children}
          </AppShell>
        </WalletProvider>
      </ChainProvider>
    </FundingProvider>
  );
}
