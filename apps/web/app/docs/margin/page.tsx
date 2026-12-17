import Link from "next/link";
import type { Metadata } from "next";
import { Doc, Note } from "@/components/docs/Doc";
import styles from "@/components/docs/Docs.module.css";
import { docPage } from "@/lib/docs";

const page = docPage("/docs/margin");
export const metadata: Metadata = { title: page.title, description: page.summary };

export default function MarginDoc() {
  return (
    <Doc href={page.href}>
      <h2>Margin</h2>
      <p>
        Every position has its own margin, in USDC. It is isolated: one position&apos;s loss never touches another
        position or your wallet, and <b>you never owe more than the margin you posted</b>.
      </p>
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th />
              <th>Beta default</th>
              <th>On 10,000 USDC</th>
              <th>What it is for</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Initial margin</td>
              <td>2% of notional</td>
              <td>200 USDC</td>
              <td>The least you post to open, and the least equity left after removing margin</td>
            </tr>
            <tr>
              <td>Maintenance margin</td>
              <td>1% of notional</td>
              <td>100 USDC</td>
              <td>Below it, the position can be liquidated</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        Both are fixed for the position when it opens: a later change to the market&apos;s parameters never alters an
        open position&apos;s margin rules, fixed rate or close fee.
      </p>
      <p>
        A position&apos;s <b>equity</b> is its margin plus its accrued result on the prints already applied. The
        estimate of the hours still to come (mark-to-market) does not count.
      </p>

      <h2>Adding and removing margin</h2>
      <ul>
        <li>
          <b>Add</b> any time while the position is open, its expiry print is not yet applied and the market is not frozen. It moves the position further
          from liquidation.
        </li>
        <li>
          <b>Remove</b> needs a fresh feed (every past hour&apos;s print applied), and the equity left after the
          removal must be at least the initial margin.
        </li>
      </ul>

      <h2>Closing early</h2>
      <p>Only the owner can close before expiry. The close pays:</p>
      <pre>accrued result + the remaining hours at the pool&apos;s current unwind quote − a 5 bps fee</pre>
      <p>
        The unwind quote is the pool&apos;s quote for the opposite side at your size, so it includes the half spread against you. You set a minimum payout, and the close fails rather than pay less. If an hour has ended and its print is not
        yet applied, the close is held; see <Link href="/docs/late-hour">When the feed is late</Link>.
      </p>

      <h2>Liquidation</h2>
      <p>
        When equity falls below maintenance margin, <b>anyone</b> can liquidate the position. It is closed at the last
        applied print:
      </p>
      <ul>
        <li>the liquidator receives up to 0.25% of notional, at most 50 USDC;</li>
        <li>the pool receives the rest of a 0.50% charge;</li>
        <li>what remains of the equity is yours to claim.</li>
      </ul>
      <p>
        A liquidation charges no fee beyond that 0.50%. If the loss was larger than the margin, the difference is the
        pool&apos;s bad debt, never yours.
      </p>
      <Note title="For scale">
        <p>
          The worst possible move of one print is twice the cap: 0.08% of notional, or 8 USDC on 10,000 USDC. From
          initial to maintenance margin is 100 USDC, more than 12 such prints. Every market must keep its maintenance
          margin at least 12 worst prints wide. The largest 7-day sum of prints seen on SOL in the year to 2026-12-06 was 0.58% of notional, or 58 USDC. That is history, not a limit.
        </p>
      </Note>
      <p>
        Positions shows the distance to liquidation for each position. Adding margin is the only way to widen it
        without closing.
      </p>
    </Doc>
  );
}
