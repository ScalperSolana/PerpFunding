import styles from "@/components/trading/Trading.module.css";
import { Disclosures } from "@/components/ui/Disclosures";
import { FeedBadge } from "@/components/ui/FeedBadge";
import ds from "@/components/ui/ds.module.css";

/**
 * The pool panel (06 §6.5) before any pool exists: what LPs do, the rules, the fee split of
 * 01 §1.2 and the fields the panel will show, with no numbers. 01 §1.1 rule 3: no return is
 * described or projected.
 */
const FIELDS: { name: string; what: string }[] = [
  {
    name: "Pool value (LP NAV)",
    what: "USDC the LPs own, minus what the pool owes traders now. It can be negative.",
  },
  { name: "Share price", what: "Pool value per share." },
  { name: "Your shares", what: "Shares held by the connected wallet." },
  {
    name: "Their value",
    what: "What a withdrawal of them would pay now, by the withdrawal formula.",
  },
  { name: "Locked until", what: "The end of the 24-hour lock from your last deposit." },
  {
    name: "Cover and buffer",
    what: "What the pool must keep against its value while positions are open.",
  },
  {
    name: "Unvested fees",
    what: "Fees paid in the last 24 hours that have not reached the pool value yet.",
  },
  { name: "Bad debt", what: "Trader losses beyond their margin, recorded when they happen." },
];

export function Pool() {
  return (
    <div className={styles.stack}>
      <div className={styles.layout}>
        <section className={styles.panel} aria-labelledby="lp-h">
          <div className={styles.panelHead}>
            <h2 id="lp-h" className={styles.panelTitle}>
              What LPs do
            </h2>
            <FeedBadge state={{ kind: "prelaunch" }} />
          </div>
          <div className={styles.plain}>
            <p>
              Each market has its own USDC pool. LPs deposit into it, and the pool takes the other
              side of every position in that market. When traders win, the pool pays; when they
              lose, the pool collects. <strong>Deposits can lose value.</strong>
            </p>
            <p>
              LPs share the pool&rsquo;s gains and losses on its net position, 80% of the fees and
              the spread between the Long and Short quotes. Nothing here forecasts what that comes
              to.
            </p>
          </div>
          <h3 className={styles.smallTitle}>Rules</h3>
          <ul className={styles.plain}>
            <li>
              <strong>
                Every deposit restarts a 24-hour lock on all of the wallet&rsquo;s shares
              </strong>
              , not only the new ones.
            </li>
            <li>
              <strong>A withdrawal is refused while the pool needs the money as cover</strong>: the
              USDC it would owe if every remaining print of every open position hit the cap against
              it, plus a buffer. With no open positions there is no such limit.
            </li>
            <li>
              Fees reach the pool value evenly over 24 hours, so a new deposit does not take fees
              paid before it.
            </li>
            <li>
              While an hour&rsquo;s print is pending, a withdrawal is valued as if that print went
              fully against the pool. The app waits for the print by default.
            </li>
            <li>The smallest deposit is 10 USDC. Shares cannot be transferred.</li>
          </ul>
        </section>

        <section className={styles.panel} aria-labelledby="fees-h">
          <h2 id="fees-h" className={styles.panelTitle}>
            Fees
          </h2>
          <dl className={styles.rows}>
            <div>
              <dt>Opening a position</dt>
              <dd>5 bps of notional</dd>
            </div>
            <div>
              <dt>Closing early</dt>
              <dd>5 bps of notional</dd>
            </div>
            <div>
              <dt>At expiry, liquidation or claim</dt>
              <dd>none</dd>
            </div>
            <div>
              <dt>To LPs, reaching the pool over 24 hours</dt>
              <dd>80% of each fee</dd>
            </div>
            <div>
              <dt>To the protocol</dt>
              <dd>20% of each fee</dd>
            </div>
          </dl>
          <div className={styles.actions}>
            <button type="button" className={styles.primary} disabled aria-describedby="pool-why">
              Deposit
            </button>
            <button type="button" className={styles.secondary} disabled aria-describedby="pool-why">
              Withdraw
            </button>
          </div>
          <p id="pool-why" className={styles.muted}>
            Deposit and Withdraw open when the pool launches. No PerpFunding program or pool is
            deployed yet, and nothing can be signed.
          </p>
        </section>
      </div>

      <section className={styles.panel} aria-labelledby="fields-h">
        <div className={styles.panelHead}>
          <h2 id="fields-h" className={styles.smallTitle}>
            What this panel will show
          </h2>
          <span className={styles.tagPlain}>after launch</span>
        </div>
        <dl className={ds.defs}>
          {FIELDS.map((f) => (
            <div key={f.name}>
              <dt>{f.name}</dt>
              <dd>{f.what}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Disclosures lead="Before you deposit" />
    </div>
  );
}
