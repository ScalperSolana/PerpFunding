import Link from "next/link";
import type { Metadata } from "next";
import { Doc, Note } from "@/components/docs/Doc";
import styles from "@/components/docs/Docs.module.css";
import { DOCS, docPage } from "@/lib/docs";

const page = docPage("/docs");
export const metadata: Metadata = { title: { absolute: "Docs · PerpFunding" }, description: page.summary };

export default function DocsHome() {
  return (
    <Doc href={page.href}>
      <p>
        PerpFunding is a <b>fixed-versus-floating swap on the hourly funding rate of a Phoenix perpetual market</b>,
        settled in USDC on Solana.
      </p>
      <ul>
        <li>
          Phoenix settles funding once an hour for every perp market. That hourly rate is the <b>print</b>.
        </li>
        <li>
          You open a position with a notional in USDC, an expiry and a side. <b>Long Floating</b> receives each print
          and pays a fixed hourly rate agreed at open; <b>Short Floating</b> pays each print and receives the fixed
          rate.
        </li>
        <li>
          The other side of every position is a <b>USDC pool</b> funded by liquidity providers (LPs). The pool quotes
          the fixed rate.
        </li>
        <li>
          The program reads Phoenix&apos;s funding on-chain. It never trades on Phoenix, never holds a Phoenix position
          and never touches your Phoenix account. You do not need a Phoenix position to trade.
        </li>
      </ul>

      <Note title="Four things to know first">
        <ol>
          <li>
            <b>It is not a guaranteed hedge.</b> A position offsets the funding of a perp only approximately: the
            swap&apos;s notional is fixed in USDC while a perp&apos;s moves with price; each print is capped at ±0.04%
            per hour here while Phoenix&apos;s own cap is higher; the print uses Phoenix&apos;s mark price at the
            moment of sync, not at the moment of settlement; and fees are charged on open and on early close.
          </li>
          <li>
            <b>It does not hedge price.</b> Only the funding part of a perp is affected.
          </li>
          <li>
            <b>LP deposits are at risk.</b> The pool takes the other side of every trade and can lose. No projected
            return is shown.
          </li>
          <li>
            <b>A new position earns the print of the hour in progress.</b> A position opened at 10:59 UTC earns the
            whole 11:00 print.
          </li>
        </ol>
      </Note>

      <Note title="What the beta does not protect">
        <ul>
          <li><b>No audit yet.</b> The program has not been externally audited; an audit is required before public launch.</li>
          <li><b>An applied print is final.</b> There is no dispute or correction, even if the source later turns out to have been wrong.</li>
          <li><b>No insurance fund.</b> A trader&apos;s loss beyond their margin is a loss to that market&apos;s LPs at once.</li>
          <li><b>Unpaid gains are paid only from the pool&apos;s later cash</b>, first come, with no sharing between unpaid winners. If that cash never comes, the market stays insolvent until a program upgrade adds recovery.</li>
          <li><b>Liquidation depends on someone sending it.</b> A keeper normally does; opens are not held back if liquidations fall behind.</li>
          <li><b>The admin and the guardian are trusted and post no bond.</b> The guardian can pause sync, opens and deposits; the admin can also change market parameters after a 24-hour delay. Neither can write a print, move margin or pool cash, or change an open position&apos;s terms, but the program itself can be upgraded.</li>
          <li><b>Markets are independent.</b> One market&apos;s pool never covers another&apos;s.</li>
        </ul>
      </Note>

      <h2>Who it is for</h2>
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>You are</th>
              <th>What you do</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>A hedger</td>
              <td>
                You hold a Phoenix perp and open the matching side (long perp: Long Floating; short perp: Short
                Floating), so the funding you pay or receive comes close to a fixed rate until the expiry.
              </td>
            </tr>
            <tr>
              <td>A speculator</td>
              <td>
                You hold no perp. You open Long Floating if you expect funding above the quoted fixed rate, Short
                Floating if below.
              </td>
            </tr>
            <tr>
              <td>An LP</td>
              <td>
                You deposit USDC into one market&apos;s pool. The pool earns 80% of fees and the spread, and takes the
                gains and losses of its net position.
              </td>
            </tr>
            <tr>
              <td>A bot or integrator</td>
              <td>
                You read accounts and events, and quote and send with the SDK. Liquidation, settlement, claim and sync
                are open to anyone.
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>At a glance</h2>
      <p>The beta defaults. Each market stores its own values, and the app shows the ones in force.</p>
      <div className={styles.tableWrap}>
        <table>
          <tbody>
            <tr>
              <th scope="row">Markets</th>
              <td>SOL first; BTC and ETH by configuration. Each market has its own pool</td>
            </tr>
            <tr>
              <th scope="row">Notional</th>
              <td>100 to 10,000 USDC. It is not deposited: you post margin</td>
            </tr>
            <tr>
              <th scope="row">Expiries</th>
              <td>Daily at 00:00 UTC, 24 to 744 prints away (1 to 31 days)</td>
            </tr>
            <tr>
              <th scope="row">Margin</th>
              <td>Isolated per position: 2% initial, 1% maintenance. Your loss is limited to the margin you post (including any you add) plus the opening fee</td>
            </tr>
            <tr>
              <th scope="row">Fees</th>
              <td>5 bps of notional to open, 5 bps to close early. None at expiry, settlement or claim. A liquidation takes a charge of up to 0.50% of notional instead</td>
            </tr>
            <tr>
              <th scope="row">Print cap</th>
              <td>±0.04% per hour</td>
            </tr>
            <tr>
              <th scope="row">Collateral</th>
              <td>USDC only</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>The pages</h2>
      <ul className={styles.cards}>
        {DOCS.slice(1).map((d) => (
          <li key={d.href}>
            <Link href={d.href}>
              <b>{d.title}</b>
              {d.summary}
            </Link>
          </li>
        ))}
      </ul>
    </Doc>
  );
}
