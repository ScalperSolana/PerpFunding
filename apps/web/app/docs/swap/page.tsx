import Link from "next/link";
import type { Metadata } from "next";
import { Doc, Note } from "@/components/docs/Doc";
import styles from "@/components/docs/Docs.module.css";
import { docPage } from "@/lib/docs";

const page = docPage("/docs/swap");
export const metadata: Metadata = { title: page.title, description: page.summary };

export default function SwapDoc() {
  return (
    <Doc href={page.href}>
      <h2>Prints</h2>
      <p>
        Phoenix settles funding on each perp market once an hour. That hourly rate, as a fraction of notional, is the{" "}
        <b>print</b>. A positive print means Phoenix longs paid shorts that hour; a negative print means shorts paid
        longs.
      </p>
      <ul>
        <li>
          Each print covers the hour before an hour boundary (a whole hour in UTC). The print settled at 11:00 UTC
          covers 10:00 to 11:00.
        </li>
        <li>
          The program reads Phoenix&apos;s funding account on-chain. Reading it and applying the newly settled prints
          is <b>sync</b>; anyone can call it, and a keeper normally does within seconds of each boundary. No keeper or
          guardian can write a print.
        </li>
        <li>
          Each print is <b>capped at ±0.04% per hour</b> (the market&apos;s cap). A print beyond the cap counts as the cap, up to the program&apos;s hard ceiling of 0.10% per hour. A print above that ceiling is never applied: the feed stays late and, after 24 hours, anyone can freeze the market (see <Link href="/docs/late-hour">When the feed is late</Link>). Phoenix&apos;s own cap is higher, which is one reason a position is not a guaranteed hedge.
        </li>
      </ul>

      <h2>The two sides</h2>
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Side</th>
              <th>Each hour you</th>
              <th>You gain when</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Long Floating</td>
              <td>receive the print and pay the fixed rate</td>
              <td>prints are above the fixed rate</td>
            </tr>
            <tr>
              <td>Short Floating</td>
              <td>pay the print and receive the fixed rate</td>
              <td>prints are below the fixed rate</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        The notional is the USDC amount the rates apply to. It is not deposited and not lent: you post margin, and the
        position settles only the difference between the prints and the fixed rate.
      </p>
      <p>After a position has earned n prints, its profit or loss is:</p>
      <pre>PnL = side × notional × (sum of the n prints − fixed rate × n)</pre>
      <p>where side is +1 for Long Floating and −1 for Short Floating.</p>

      <h2>The fixed rate</h2>
      <p>
        The pool quotes the fixed rate from a curve, and the app computes the same quote from the market&apos;s
        on-chain account. The quote has three parts:
      </p>
      <ul>
        <li>
          <b>The anchor</b>: a slow-moving average of recent prints (after the cap), the centre of the curve.
        </li>
        <li>
          <b>Skew</b>: the more the open positions of a series (one market and one expiry) lean to Long Floating,
          the higher the fixed rate, and the more they lean to Short Floating, the lower. The effect grows with the
          notional and with the hours left.
        </li>
        <li>
          <b>The half spread</b>: added for Long Floating and taken off for Short Floating.
        </li>
      </ul>
      <p>
        The quote always rounds against the trader. An open whose quote would be beyond the cap fails. Use the Curve
        tab on Trade to see the quote for each expiry and size.
      </p>

      <h2>Opening</h2>
      <ol>
        <li>Pick a market, a side, a notional and an expiry. Expiries are at 00:00 UTC, 24 to 744 prints away.</li>
        <li>The ticket shows the fixed rate, the fee, the margin it needs and the four disclosures.</li>
        <li>
          You sign one transaction. The program computes the quote again and fails rather than fill at a worse rate
          than your limit, a higher fee, or a different print number than the one the quote was made on.
        </li>
        <li>
          The position exists with its fixed rate locked. It earns every print from the next boundary through its
          expiry, including the print of the hour in progress.
        </li>
      </ol>
      <p>
        For 10,000 USDC of notional at the defaults: fee 5 USDC, initial margin 200 USDC, maintenance margin 100 USDC.
      </p>
      <Note title="The feed must be fresh">
        <p>
          Opening needs every past hour&apos;s print applied. In the few seconds after each boundary, before that
          hour&apos;s print is applied, the ticket waits. See <Link href="/docs/late-hour">When the feed is late</Link>.
        </p>
      </Note>

      <h2>Holding</h2>
      <p>
        You do nothing while you hold. Positions shows two figures separately: <b>accrued</b>, the result of the prints
        already applied, and <b>mark-to-market</b>, an estimate of the remaining hours at the pool&apos;s current
        unwind quote. Only accrued counts towards liquidation.
      </p>

      <h2>Worked example: hedging a Phoenix long</h2>
      <p>
        You are long 10,000 USDC of SOL-PERP on Phoenix and open a 10,000 USDC Long Floating position at a fixed rate
        of 0.0013% per hour.
      </p>
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Hour</th>
              <th>Print</th>
              <th>Perp funding paid</th>
              <th>Swap receives</th>
              <th>Swap pays</th>
              <th>Swap PnL</th>
              <th>Net cost</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>1</td>
              <td>+0.0012%</td>
              <td>0.12</td>
              <td>0.12</td>
              <td>0.13</td>
              <td>−0.01</td>
              <td>0.13</td>
            </tr>
            <tr>
              <td>2</td>
              <td>+0.0020%</td>
              <td>0.20</td>
              <td>0.20</td>
              <td>0.13</td>
              <td>+0.07</td>
              <td>0.13</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        In both hours the net cost is 0.13 USDC, the fixed rate. That holds before the 5 USDC opening fee (and a 5 USDC close fee if you close early), only while the perp&apos;s notional stays at 10,000 USDC, the print stays inside the cap and the two marks agree, and only until the swap&apos;s expiry; the perp does not expire.
        The SOL price exposure is untouched.
      </p>

      <h2>Worked example: a view on funding</h2>
      <p>
        You open a 5,000 USDC Short Floating position at a fixed rate of 0.0013% per hour, 100 prints before its
        expiry. The prints then average 0.0008% per hour.
      </p>
      <pre>{`PnL = −1 × 5,000 × (100 × 0.0008% − 100 × 0.0013%)
    = 5,000 × 0.0005% × 100
    = 2.50 USDC`}</pre>
      <p>
        The opening fee is 5,000 × 5 bps = 2.50 USDC, so held to expiry the result is zero after the fee. An early close is priced differently: it pays the result of the prints already applied, plus the remaining hours at the pool&apos;s unwind quote at that moment (the Long Floating quote, which includes the half spread against you), minus a 5 bps close fee of 2.50 USDC. Closed after 50 prints, the applied prints give +1.25 USDC. If the unwind quote is still 0.0013%, the remaining hours are worth nothing and the result after both fees is −3.75 USDC; only if it has fallen to 0.0008% are they worth +1.25 USDC, for −2.50 USDC after both fees. Before fees the position loses if the prints average above 0.0013%; held to expiry and after the opening fee, it loses if they average above 0.0008%.
      </p>
    </Doc>
  );
}
