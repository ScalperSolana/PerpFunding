"use client";

import styles from "@/components/trading/Trading.module.css";
import ds from "@/components/ui/ds.module.css";
import own from "./Positions.module.css";
import { ConnectWallet } from "@/components/wallet/ConnectWallet";
import { shortAddress, useWallet } from "@/lib/client/wallet";

/** What each position row will show once positions can exist (06 §6.5). No numbers. */
const COLUMNS: { name: string; what: string }[] = [
  {
    name: "Market, expiry, side",
    what: "For example SOL, the 00:00 UTC expiry date, Long Floating.",
  },
  { name: "Notional", what: "The USDC amount the rates apply to." },
  {
    name: "Fixed rate",
    what: "Locked at open, per hour, with the simple annual figure (× 8,760).",
  },
  {
    name: "Prints earned",
    what: "How many prints the position has earned, and their hourly history.",
  },
  {
    name: "Index at open and now",
    what: "The market's sum of applied prints when you opened, and now.",
  },
  {
    name: "Accrued profit or loss",
    what: "From applied prints only. Always shown on its own, never summed with the estimate.",
  },
  {
    name: "Mark-to-market, estimate",
    what: "The remaining hours valued at the pool's current unwind quote. Labelled an estimate.",
  },
  {
    name: "Pending mark",
    what: "Only while an hour has ended and its print is not applied yet: that print at the cap against you.",
  },
  { name: "Close value", what: "What an early close would pay now, after the close fee." },
  { name: "Margin, equity, im, mm", what: "Equity is margin plus accrued profit or loss." },
  {
    name: "Distance to liquidation",
    what: "Equity minus mm in USDC, and as a number of worst-case prints.",
  },
];

const BUTTONS: { name: string; when: string }[] = [
  { name: "Add margin", when: "While the position is open and the market is not frozen." },
  { name: "Remove margin", when: "With a fresh feed, down to the initial margin." },
  { name: "Close", when: "Before expiry. Waits for this hour's print by default." },
  { name: "Settle", when: "After the expiry print is applied, or if the market is frozen." },
  { name: "Claim", when: "After settlement or liquidation, to your USDC account." },
];

export function Positions() {
  const { account } = useWallet();
  return (
    <div className={styles.stack}>
      {!account ? (
        <section className={ds.panel} aria-labelledby="connect-h">
          <div className={ds.empty}>
            <h2 id="connect-h" className={ds.emptyTitle}>
              Connect a wallet to see its positions
            </h2>
            <p className={ds.emptyText}>
              Positions belong to the wallet that opened them. Connecting only shares your address
              with this page; nothing is signed.
            </p>
            <ConnectWallet align="start" />
          </div>
        </section>
      ) : (
        <section className={ds.panel} aria-labelledby="none-h">
          <div className={ds.empty}>
            <div className={own.emptyHead}>
              <h2 id="none-h" className={ds.emptyTitle}>
                No positions
              </h2>
              <span className={`${own.addr} mono`}>{shortAddress(account.address)}</span>
            </div>
            <p className={ds.emptyText}>
              No PerpFunding program is deployed yet, so no wallet can hold a position. Once the
              pool launches, each position you open is listed here, read from its on-chain account.
            </p>
          </div>
        </section>
      )}
      <section className={own.explain} aria-labelledby="cols-h">
        <div className={own.explainHead}>
          <h2 id="cols-h" className={own.explainTitle}>
            What each position will show
          </h2>
          <span className={own.addr}>after launch</span>
        </div>
        <dl className={ds.defs}>
          {COLUMNS.map((c) => (
            <div key={c.name}>
              <dt>{c.name}</dt>
              <dd>{c.what}</dd>
            </div>
          ))}
        </dl>
        <h3 className={own.explainSub}>Actions on a position</h3>
        <dl className={ds.defs}>
          {BUTTONS.map((b) => (
            <div key={b.name}>
              <dt>{b.name}</dt>
              <dd>{b.when}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
