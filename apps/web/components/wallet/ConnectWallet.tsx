"use client";

import { useConnect, useDisconnect, useWallets, type UiWallet } from "@wallet-standard/react";
import { useEffect, useRef, useState } from "react";
import { usdc } from "@funding/feed-client";
import { useBalances } from "@/lib/client/balances";
import { useChain } from "@/lib/client/chain";
import { useUsdcBalance } from "@/lib/client/usdc";
import { isSolanaWallet, shortAddress, useWallet } from "@/lib/client/wallet";
import styles from "./ConnectWallet.module.css";

/**
 * Connect button and wallet menu. Connecting only reads the address; nothing is signed.
 * `align="start"` opens the menu from the button's left edge, for a button placed in page content.
 */
export function ConnectWallet({ align = "end" }: { align?: "start" | "end" } = {}) {
  const wallets = useWallets().filter(isSolanaWallet);
  const { wallet, account } = useWallet();
  const { network } = useChain();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (
        e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className={styles.wrap} ref={ref}>
      <button
        type="button"
        className={account ? styles.connected : styles.connect}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {account ? (
          <>
            {wallet?.icon ? <img src={wallet.icon} alt="" width={16} height={16} /> : null}
            <span className="mono">{shortAddress(account.address)}</span>
          </>
        ) : (
          <>
            <span className={styles.long}>Connect wallet</span>
            <span className={styles.short}>Connect</span>
          </>
        )}
      </button>
      {open ? (
        <div
          className={align === "start" ? `${styles.menu} ${styles.menuStart}` : styles.menu}
          role="menu"
        >
          {account && wallet ? (
            <Connected wallet={wallet} onDone={() => setOpen(false)} />
          ) : wallets.length === 0 ? (
            <p className={styles.note}>
              No Solana wallet found in this browser. Install one that supports the Wallet Standard
              (for example Phantom, Solflare or Backpack), then reload.
            </p>
          ) : (
            <>
              <p className={styles.head}>Choose a wallet</p>
              {wallets.map((w) => (
                <WalletOption
                  key={w.name}
                  wallet={w}
                  onError={setError}
                  onDone={() => setOpen(false)}
                />
              ))}
              <p className={styles.note}>
                {network
                  ? `Connecting shares your address with this page. You sign each transaction in the wallet; this is a test network (${network.name}).`
                  : "Connecting shares your address with this page. Nothing is signed: no PerpFunding program is deployed yet."}
              </p>
            </>
          )}
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function WalletOption({
  wallet,
  onError,
  onDone,
}: {
  wallet: UiWallet;
  onError: (e: string | null) => void;
  onDone: () => void;
}) {
  const [connecting, connect] = useConnect(wallet);
  const { setConnected } = useWallet();
  return (
    <button
      type="button"
      role="menuitem"
      className={styles.option}
      disabled={connecting}
      onClick={async () => {
        onError(null);
        try {
          const accounts = await connect();
          const first = accounts.find((a) => a.chains.some((c) => c.startsWith("solana:")));
          if (!first) throw new Error(`${wallet.name} returned no Solana account`);
          setConnected(wallet, first);
          onDone();
        } catch (e) {
          onError(e instanceof Error ? e.message : String(e));
        }
      }}
    >
      <img src={wallet.icon} alt="" width={20} height={20} />
      <span>{wallet.name}</span>
      {connecting ? <span className={styles.dim}>Connecting…</span> : null}
    </button>
  );
}

function Connected({ wallet, onDone }: { wallet: UiWallet; onDone: () => void }) {
  const [disconnecting, disconnect] = useDisconnect(wallet);
  const { account, setConnected } = useWallet();
  const { network } = useChain();
  return (
    <>
      <p className={styles.head}>{wallet.name}</p>
      <p className={`mono ${styles.address}`}>{account?.address}</p>
      {network ? (
        <TestUsdcLine address={account?.address ?? null} name={network.name} />
      ) : (
        <UsdcLine address={account?.address ?? null} />
      )}
      {network ? (
        <a className={styles.option} role="menuitem" href="/app/wallet">
          Wallet and faucet
        </a>
      ) : null}
      <button
        type="button"
        role="menuitem"
        className={styles.option}
        disabled={disconnecting}
        onClick={async () => {
          try {
            await disconnect();
          } finally {
            setConnected(null, null);
            onDone();
          }
        }}
      >
        Disconnect
      </button>
    </>
  );
}

/** The wallet's USDC on Solana mainnet, read over RPC by the server. Display only. */
function UsdcLine({ address }: { address: string | null }) {
  const b = useUsdcBalance(address);
  if (b.kind === "idle") return null;
  return (
    <p className={styles.note}>
      USDC on Solana mainnet:{" "}
      {b.kind === "ok" ? (
        <span className="mono">{usdc(b.atoms)}</span>
      ) : b.kind === "error" ? (
        "could not be read"
      ) : (
        "reading…"
      )}
    </p>
  );
}

/** The wallet's test USDC on the funding network. */
function TestUsdcLine({ address, name }: { address: string | null; name: string }) {
  const { balances } = useBalances(address);
  return (
    <p className={styles.note}>
      Test USDC on {name}:{" "}
      {balances ? (
        <span className="num">{balances.usdcAtoms === null ? "0.00" : usdc(balances.usdcAtoms)}</span>
      ) : (
        "reading…"
      )}
    </p>
  );
}
