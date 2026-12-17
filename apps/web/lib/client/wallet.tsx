"use client";

import { useWallets, type UiWallet, type UiWalletAccount } from "@wallet-standard/react";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

/**
 * The connected Solana wallet, through the wallet standard: any installed wallet that registers
 * itself (Phantom, Solflare, Backpack and others) is listed. The app holds no key (06 §6.5).
 *
 * Screens that sign take the account from here and use @solana/react's signer hooks (on a test
 * network; before launch nothing is signed). The last wallet connected is remembered by name in
 * this browser, and its account is picked up again after a reload when the wallet still
 * exposes it (the test wallet reconnects silently; others after their own approval).
 */

const LAST = "perpfunding:last-wallet";
type Choice = { wallet: UiWallet | null; account: UiWalletAccount | null };

interface WalletState {
  wallet: UiWallet | null;
  account: UiWalletAccount | null;
  setConnected: (wallet: UiWallet | null, account: UiWalletAccount | null) => void;
}

const Ctx = createContext<WalletState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  // `undefined`: nothing chosen in this page yet, so the remembered wallet applies.
  const [chosen, setChosen] = useState<Choice | undefined>(undefined);
  const wallets = useWallets();
  const remembered = useMemo<Choice | null>(() => {
    if (chosen !== undefined || typeof window === "undefined") return null;
    const name = window.localStorage.getItem(LAST);
    const w = name ? wallets.find((x) => x.name === name) : undefined;
    const a = w?.accounts.find((x) => x.chains.some((c) => c.startsWith("solana:")));
    return w && a ? { wallet: w, account: a } : null;
  }, [wallets, chosen]);
  const { wallet, account } = chosen ?? remembered ?? { wallet: null, account: null };
  const value = useMemo<WalletState>(
    () => ({
      wallet,
      account,
      setConnected: (w, a) => {
        setChosen({ wallet: w, account: a });
        try {
          if (w) window.localStorage.setItem(LAST, w.name);
          else window.localStorage.removeItem(LAST);
        } catch {
          /* storage unavailable: nothing is remembered */
        }
      },
    }),
    [wallet, account],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}

/** Wallets that can connect and speak Solana. */
export function isSolanaWallet(w: UiWallet): boolean {
  return w.features.includes("standard:connect") && w.chains.some((c) => c.startsWith("solana:"));
}

/** "7xKX…gAsU" */
export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
