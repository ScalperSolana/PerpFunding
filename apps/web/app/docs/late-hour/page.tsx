import type { Metadata } from "next";
import { Doc, Note } from "@/components/docs/Doc";
import styles from "@/components/docs/Docs.module.css";
import { docPage } from "@/lib/docs";

const page = docPage("/docs/late-hour");
export const metadata: Metadata = { title: page.title, description: page.summary };

export default function LateHourDoc() {
  return (
    <Doc href={page.href}>
      <h2>Pending prints</h2>
      <p>
        When an hour ends, its print is <b>pending</b> until a sync applies it. That normally takes a few seconds
        after each boundary. It takes longer if Phoenix has not settled the hour, if the reading fails the
        program&apos;s checks, or if a guardian has paused sync. A guardian can pause; it cannot write a print.
      </p>
      <p>
        While any print is pending the feed is <b>Late</b>, and the market badge says so with the time since the
        boundary. A paused sync stops new risk at once, even in the middle of an hour, because a paused feed is never
        fresh.
      </p>

      <h2>What works while the feed is late</h2>
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Action</th>
              <th>While a print is pending</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Open, Deposit, Remove margin</td>
              <td>Off. The program refuses them until the feed is fresh</td>
            </tr>
            <tr>
              <td>Close, Withdraw</td>
              <td>Held. After a minute the app offers to go ahead at the worst case, with its cost shown</td>
            </tr>
            <tr>
              <td>Add margin, Settle, Claim</td> <td>Work as usual. Settle needs the expiry print applied; if that print is the one pending, wait for it or close early at the worst case</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>The held Close and Withdraw</h2>
      <p>
        A close or a withdrawal made while prints are pending values each pending print at the <b>worst rate for you</b>: the cap, against the party leaving. For a close, each pending print counts at the cap against your side. For a withdrawal, each counts at the cap against the pool on every open position, Long and Short alike (the haircut), which is worse than any one print could be.
      </p>
      <p>
        So the app sends closes and withdrawals that refuse any pending print, and holds the button until the print
        is applied. If the print has not landed after a minute, it offers the worst case:
      </p>
      <ul>
        <li>it shows what the pending print could cost you, and the least you would receive;</li>
        <li>you choose whether to go ahead; nothing is sent until you do;</li>
        <li>the transaction still fails rather than pay less than the amount shown.</li>
      </ul>
      <Note title="No refund for leaving at the worst case">
        <p>
          If sync resumes within 24 hours (48 when Phoenix itself paused the market), the missed hours are applied and positions that stayed open earn them. The program sees only the total funding over the gap, so it splits it evenly across those hours, and the cap applies to each hour&apos;s share; this can differ from the hourly prints Phoenix published. A position or deposit that left during the gap at the worst case is
          not refunded.
        </p>
      </Note>

      <h2>A frozen market</h2>
      <p>
        If a market stays late for 24 hours, anyone can freeze it. When Phoenix itself paused the market, the wait is
        48 hours instead, the longest a market can still catch up. <b>A freeze is permanent.</b>
      </p>
      <ul>
        <li>No more prints are applied.</li>
        <li>Every open position is settled at the last applied print; later hours are cancelled for both sides.</li>
        <li>The app shows a banner, and only Settle and Claim remain for positions.</li>
        <li>LPs can withdraw once every position in the market is settled.</li>
      </ul>
    </Doc>
  );
}
