"use client";

import Link from "next/link";
import ds from "@/components/ui/ds.module.css";
import styles from "@/components/trading/Trading.module.css";
import { ChainGate } from "@/components/wallet/ChainGate";
import { ConnectWallet } from "@/components/wallet/ConnectWallet";
import { SignLabel } from "@/components/ui/SignLabel";
import { ScreenSkeleton } from "@/components/ui/Skeleton";
import { useChain } from "@/lib/client/chain";
import { useWallet } from "@/lib/client/wallet";
import { PositionsTable } from "./PositionsTable";

/**
 * Positions on a test network (06 §6.5 "Positions", plan/P6-live.md task 8): the wallet's
 * summary strip, then one row per position with accrued PnL on applied prints and the
 * mark-to-market of the remaining hours as two numbers, margin and the distance to
 * liquidation, and Close, Settle or Claim; a row expands for the close value after the fee,
 * the margin controls and the rest.
 */
export function PositionsLive() {
  const { account } = useWallet();
  const { snapshot, math } = useChain();
  if (!account) {
    return (
      <div className={ds.panel}>
        <div className={ds.empty}>
          <p className={ds.emptyTitle}>Connect a wallet to see its positions.</p>
          <p className={ds.emptyText}>
            Positions belong to the wallet that opened them. Connecting shares only your address;
            nothing is signed.
          </p>
          <ConnectWallet align="start" />
        </div>
        <Preview />
      </div>
    );
  }
  if (!snapshot || math !== "ready") return <ScreenSkeleton note="Reading the network…" />;
  return (
    <ChainGate account={account}>
      <div className={styles.stack}>
        <PositionsTable
          account={account}
          empty={
            <div className={ds.panel}>
              <div className={ds.empty}>
                <p className={ds.emptyTitle}>No open positions.</p>
                <p className={ds.emptyText}>
                  Fix the hourly funding of a market until an expiry: pick a side, a size and an
                  expiry on Trade.
                </p>
                <Link href="/app/trade" className={ds.primary}>
                  Open one on Trade
                </Link>
              </div>
              <Preview />
            </div>
          }
        />
        <SignLabel />
      </div>
    </ChainGate>
  );
}

/** The columns a position will show, as a faint outline under an empty state: what the screen
 * is for before there is anything in it. Decorative; the table itself has the real headers. */
function Preview() {
  const cols = [
    "Market",
    "Side",
    "Expiry",
    "Notional",
    "Fixed, per hour",
    "Accrued",
    "Mark-to-market",
    "Margin",
    "To liquidation",
  ];
  return (
    <div className={ds.outline} aria-hidden="true">
      <div className={ds.outlineHead}>
        {cols.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      {[0, 1].map((r) => (
        <div key={r} className={ds.outlineRow}>
          {cols.map((c, i) => (
            <i key={c} style={{ width: `${[52, 40, 46, 56, 60, 48, 54, 44, 50][i]! - r * 8}%` }} />
          ))}
        </div>
      ))}
    </div>
  );
}
