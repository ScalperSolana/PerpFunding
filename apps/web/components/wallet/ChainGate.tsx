"use client";

import type { UiWalletAccount } from "@wallet-standard/react";
import type { ReactNode } from "react";
import { useChain } from "@/lib/client/chain";
import { TEST_WALLET_NAME } from "@/lib/client/demoWallet";

/** Whether `account` can sign for the configured network (plan/P6-live.md task 4, chain check). */
export function canSign(account: UiWalletAccount, networkName: string): boolean {
  return (
    account.chains.includes(`solana:${networkName}` as `${string}:${string}`) &&
    account.features.includes("solana:signTransaction")
  );
}

/**
 * Renders `children` (which sign) only when the connected account supports the network's chain
 * and `solana:signTransaction`; otherwise says why. The signer hook throws on an account without
 * the chain, so nothing that signs may mount before this check.
 */
export function ChainGate({ account, children }: { account: UiWalletAccount; children: ReactNode }) {
  const { network } = useChain();
  if (!network) return null;
  if (canSign(account, network.name)) return <>{children}</>;
  return (
    <p role="alert" style={{ color: "var(--text-2)", fontSize: "var(--text-xs)" }}>
      This wallet cannot sign on {network.name}. Switch it to {network.name}, or use the {TEST_WALLET_NAME}{" "}
      from the Connect menu.
    </p>
  );
}
