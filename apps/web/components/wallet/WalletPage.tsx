"use client";

import { usdc } from "@funding/feed-client";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { ConnectWallet } from "@/components/wallet/ConnectWallet";
import { useBalances } from "@/lib/client/balances";
import { useChain } from "@/lib/client/chain";
import { registerTestWallet, TEST_WALLET_NAME } from "@/lib/client/demoWallet";
import { useWallet } from "@/lib/client/wallet";
import styles from "./WalletPage.module.css";

const sol = (lamports: bigint) => {
  const whole = lamports / 1_000_000_000n;
  const frac = (lamports % 1_000_000_000n).toString().padStart(9, "0").slice(0, 4);
  return `${whole}.${frac}`;
};

/**
 * The test network's wallet page (plan/P6-live.md §4 "Wallet"): balances, the faucet, and the
 * browser's test wallet. Not shown when no test network is configured.
 */
/** The faucet button while it waits, by the faucet's reason. */
const WAIT_TEXT: Record<string, string> = {
  wallet: "Funded",
  ip: "This connection was funded in the last hour",
  net: "Your network has had today's test funds",
  reserve: "The morning share is given out",
  daily: "The faucet's daily limit is reached",
};

export function WalletPage() {
  const { network } = useChain();
  const { wallet, account, setConnected } = useWallet();
  const { balances, error, refresh } = useBalances(account?.address ?? null);
  const [faucet, setFaucet] = useState<{ busy: boolean; msg: string | null; ok: boolean }>({
    busy: false,
    msg: null,
    ok: false,
  });
  const [exported, setExported] = useState<string | null>(null);
  // When the faucet would refuse this wallet (or this connection) again: unix seconds, or null.
  const [nextAt, setNextAt] = useState<number | null>(null);
  // Why: the faucet's reason, so the button says what the wait is about (review 2, R2-L7).
  const [why, setWhy] = useState<string | null>(null);
  const [clock, setClock] = useState(() => Math.floor(Date.now() / 1000));
  const address = account?.address ?? null;
  useEffect(() => {
    setNextAt(null);
    setWhy(null);
    if (!network || !address) return;
    let alive = true;
    fetch(`/api/faucet?wallet=${encodeURIComponent(address)}`, { cache: "no-store" })
      .then((r) =>
        r.ok ? (r.json() as Promise<{ reason?: string | null; retryAfterS?: number }>) : null,
      )
      .then((j) => {
        if (alive && j && (j.retryAfterS ?? 0) > 0) {
          setNextAt(Math.floor(Date.now() / 1000) + j.retryAfterS!);
          setWhy(j.reason ?? null);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [network, address]);
  useEffect(() => {
    if (nextAt === null) return;
    const id = setInterval(() => setClock(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(id);
  }, [nextAt]);
  const waitS = nextAt !== null && nextAt > clock ? nextAt - clock : 0;

  if (!network) {
    return (
      <>
        <PageHeader title="Wallet" />
        <p className={styles.muted}>No test network is configured, so there is no faucet.</p>
      </>
    );
  }
  const test = wallet?.name === TEST_WALLET_NAME;
  const chain = `solana:${network.name}` as const;

  const fund = async () => {
    if (!account) return;
    setFaucet({ busy: true, msg: null, ok: false });
    try {
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: account.address }),
      });
      const j = (await res.json()) as { error?: string; reason?: string; retryAfterS?: number };
      if (!res.ok) {
        if ((j.retryAfterS ?? 0) > 0) {
          setNextAt(Math.floor(Date.now() / 1000) + j.retryAfterS!);
          setWhy(j.reason ?? null);
        }
        throw new Error(j.error ?? `HTTP ${res.status}`);
      }
      setNextAt(Math.floor(Date.now() / 1000) + 24 * 3600);
      setWhy("wallet");
      setClock(Math.floor(Date.now() / 1000));
      setFaucet({ busy: false, msg: "Sent 10,000 test USDC and 0.05 SOL.", ok: true });
      refresh();
    } catch (e) {
      setFaucet({ busy: false, msg: e instanceof Error ? e.message : String(e), ok: false });
    }
  };

  return (
    <>
      <PageHeader
        title="Wallet"
        lead={`Test network (${network.name}). Test USDC has no value and cannot be moved to another network.`}
        aside={<span className={styles.net}>Test network · {network.name}</span>}
      />
      <div className={styles.grid}>
        <section className={styles.panel} aria-label="Balances">
          <div className={styles.head}>
            <h2 className={styles.title}>Balances</h2>
            {account ? <span className={`mono ${styles.address}`}>{account.address}</span> : null}
          </div>
          {!account ? (
            <div className={styles.connect}>
              <p className={styles.muted}>
                Connect a wallet on {network.name}, or use the {TEST_WALLET_NAME}: a throwaway key
                kept in this browser.
              </p>
              <ConnectWallet align="start" />
            </div>
          ) : (
            <>
              <dl className={styles.rows}>
                <div>
                  <dt>SOL, for fees</dt>
                  <dd className="num">
                    {balances ? (
                      sol(balances.lamports)
                    ) : (
                      <span className="skeleton" style={{ width: "7ch" }} aria-label="Loading" />
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Test USDC</dt>
                  <dd className="num">
                    {balances ? (
                      balances.usdcAtoms === null ? (
                        <span className={styles.none}>No account yet</span>
                      ) : (
                        usdc(balances.usdcAtoms)
                      )
                    ) : (
                      <span className="skeleton" style={{ width: "9ch" }} aria-label="Loading" />
                    )}
                  </dd>
                </div>
              </dl>
              {error ? <p className={styles.error}>Balances could not be read: {error}</p> : null}
              <div className={styles.faucet}>
                <button
                  type="button"
                  className={styles.primary}
                  disabled={faucet.busy || waitS > 0}
                  onClick={fund}
                >
                  {faucet.busy
                    ? "Sending…"
                    : waitS > 0
                      ? `${WAIT_TEXT[why ?? ""] ?? "Not now"}. Come back in ${waitS >= 3600 ? `${Math.ceil(waitS / 3600)} h` : `${Math.ceil(waitS / 60)} min`}`
                      : "Get 10,000 test USDC and 0.05 SOL"}
                </button>
                {faucet.msg ? (
                  <p className={faucet.ok ? styles.ok : styles.error} role="status">
                    {faucet.msg}
                  </p>
                ) : null}
                <p className={styles.muted}>Once per wallet per 24 hours.</p>
              </div>
            </>
          )}
        </section>

        {test ? (
          <section className={styles.panel} aria-label="Test wallet">
            <div className={styles.head}>
              <h2 className={styles.title}>{TEST_WALLET_NAME}</h2>
              <span className={styles.net}>This browser only</span>
            </div>
            <p className={styles.muted}>
              Its key is kept in this browser only. Anyone with access to this browser can use it.
              Never send real funds to it.
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => setExported(registerTestWallet(chain).exportKey())}
              >
                Show the key
              </button>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => {
                  if (
                    window.confirm(
                      "Delete this test wallet's key from this browser? Its test funds stay on-chain at its address, out of reach without the key.",
                    )
                  ) {
                    registerTestWallet(chain).forget();
                    setConnected(null, null);
                    setExported(null);
                  }
                }}
              >
                Forget this wallet
              </button>
            </div>
            {exported ? (
              <textarea className={`mono ${styles.key}`} readOnly value={exported} rows={3} />
            ) : null}
          </section>
        ) : null}
      </div>
    </>
  );
}
