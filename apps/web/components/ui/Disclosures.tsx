import styles from "@/components/trading/Trading.module.css";

/**
 * The four disclosure rules of 01 §1.1, shown on Trade, Hedge and the Pool panel (06 §6.5).
 * Rule 3 is worded so that no return is described or projected.
 */
export function Disclosures({ lead }: { lead?: string }) {
  return (
    <section className={styles.disclosures} aria-labelledby="disclosures-title">
      <h2 id="disclosures-title" className={styles.disclosuresTitle}>
        {lead ?? "Before you trade"}
      </h2>
      <ol>
        <li>
          <strong>It is not a guaranteed hedge.</strong> A position offsets a perp&rsquo;s funding
          only approximately: the swap&rsquo;s notional is fixed in USDC while a perp&rsquo;s moves
          with price; each print is capped at ±0.04% per hour here while Phoenix&rsquo;s own cap is
          higher; the print uses Phoenix&rsquo;s mark at the moment of sync, not at settlement; and
          fees are charged on open and on early close.
        </li>
        <li>
          <strong>It does not hedge price.</strong> Only the funding part of a perp is affected.
        </li>
        <li>
          <strong>LP deposits are at risk.</strong> The pool takes the other side of every trade and
          can lose. No projected return is shown.
        </li>
        <li>
          <strong>A new position earns the print of the hour in progress.</strong> A position opened
          at 10:59 UTC earns the whole 11:00 print.
        </li>
      </ol>
    </section>
  );
}
