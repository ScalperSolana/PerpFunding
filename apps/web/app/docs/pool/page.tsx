import Link from "next/link";
import type { Metadata } from "next";
import { Doc, Note } from "@/components/docs/Doc";
import styles from "@/components/docs/Docs.module.css";
import { docPage } from "@/lib/docs";

const page = docPage("/docs/pool");
export const metadata: Metadata = { title: page.title, description: page.summary };

export default function PoolDoc() {
  return (
    <Doc href={page.href}>
      <Note title="LP deposits are at risk">
        <p>
          The pool takes the other side of every position and can lose: when prints favour the traders, the pool pays. There is no insurance fund: a trader&apos;s loss beyond their margin is the LPs&apos; loss at once, and the pool relies on someone (normally a keeper) liquidating positions promptly. If the pool cannot pay a trader&apos;s gain, the market becomes insolvent and LP withdrawals are refused until that gain is paid from later cash, which may not happen without a program upgrade. There is no withdrawal queue: a withdrawal passes the checks now or fails. No projected return is shown, and nothing here is a yield or interest.
        </p>
      </Note>

      <h2>What the pool is</h2>
      <p>
        Each market has its own USDC pool, funded by liquidity providers (LPs). It is the counterparty to every
        position in that market and quotes their fixed rate. The pool takes:
      </p>
      <ul>
        <li>80% of the trading fees (the other 20% goes to the protocol), reaching the pool&apos;s value linearly over 24 hours from the next whole hour;</li><li>its part of each liquidation charge;</li>
        <li>the spread in its quotes;</li>
        <li>the gains and losses of its net position against the traders.</li>
      </ul>
      <p>
        Because fees reach the pool&apos;s value over 24 hours, a deposit cannot capture a fee at once: every holder, including a new one, shares only in the part of each fee that vests while they hold shares.
      </p>

      <h2>Value and shares</h2>
      <p>
        The pool&apos;s value (LP NAV) is the USDC the LPs own, minus the traders&apos; net result on the prints already applied (traders&apos; losses add to it), minus any gain it could not pay. It can fall below zero, and while it is below zero no one can deposit. A deposit buys shares at the current value
        per share, and a withdrawal sells them at it.
      </p>

      <h2>Depositing</h2>
      <ul>
        <li>Needs a fresh feed and at least 10 USDC (the default minimum). It is refused while deposits are paused, while the market is insolvent, and while the pool&apos;s value is below zero.</li>
        <li>While a market is permissioned, only wallets with a permit for that market can deposit or trade.</li>
        <li>
          <b>Every deposit locks all of your shares in that pool for 24 hours</b>, including shares you already held.
        </li>
        <li>You set the fewest shares you accept, and the deposit fails rather than mint fewer.</li>
      </ul>

      <h2>Withdrawing</h2>
      <p>
        After the lock you can withdraw some or all of your shares; a withdrawal does not need a fresh feed. You set
        the least USDC you accept. While positions are open the pool must stay able to pay them, so a withdrawal is
        refused if it would leave less than:
      </p>
      <div className={styles.tableWrap}>
        <table>
          <tbody>
            <tr>
              <th scope="row">Cover</th>
              <td>
                What the pool would owe if every remaining print of every open series hit the cap against it on every position, Long and Short alike. It is a
                limit on withdrawals, never taken off the pool&apos;s value.
              </td>
            </tr>
            <tr>
              <th scope="row">Buffer</th>
              <td>An extra amount above cover: the larger of a floor and 10% of cover. Zero when the market has no open positions.</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        When the market has no open positions there is no such limit, and every LP can withdraw in full unless the market is insolvent. Fees still vesting at that moment are not paid to the last LP to leave; they reach the pool&apos;s value afterwards. Pool shows
        how much can be withdrawn now.
      </p>

      <h2>A withdrawal while a print is pending</h2>
      <p>
        If an hour has ended and its print is not yet applied, a withdrawal values each such print at the cap against the pool on every open position, Long and Short alike: the <b>haircut</b>. That is a deliberately worse case than any one print could produce, so it can cost more than the pool&apos;s net exposure suggests. It comes off the whole pool&apos;s exit value, and your shares bear their
        part. The app holds Withdraw until the print is applied, which normally takes seconds, and offers the
        worst case only after a wait. See <Link href="/docs/late-hour">When the feed is late</Link>.
      </p>

      <h2>Limits on opening</h2>
      <p>
        A position opens only if the pool can carry it: the pool&apos;s value must be at least a minimum (100,000 USDC
        at the defaults) and, with the new position included, at least its cover and buffer. Each market also caps its
        open interest (250,000 USDC at the defaults). The ticket says which limit a trade would break and the largest
        notional that passes every check now.
      </p>
    </Doc>
  );
}
