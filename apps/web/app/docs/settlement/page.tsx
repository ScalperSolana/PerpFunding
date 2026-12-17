import type { Metadata } from "next";
import { Doc, Note } from "@/components/docs/Doc";
import { docPage } from "@/lib/docs";

const page = docPage("/docs/settlement");
export const metadata: Metadata = { title: page.title, description: page.summary };

export default function SettlementDoc() {
  return (
    <Doc href={page.href}>
      <h2>At expiry</h2>
      <p>
        Every expiry is at 00:00 UTC, and the print settled at that boundary (covering 23:00 to 00:00) is the last one a position earns. When it is applied,
        the series (every position of that market with that expiry) is <b>sealed</b>: its final result is fixed and
        nothing more accrues.
      </p>

      <h2>Settle, then claim</h2>
      <ol>
        <li>
          <b>Settle</b> fixes the position&apos;s final result and records what is owed to its owner: the margin plus
          the result on every print it earned.
        </li>
        <li>
          <b>Claim</b> pays that amount to the owner&apos;s USDC account.
        </li>
      </ol>
      <p>
        Anyone can call either, and a keeper normally does. If it has not, Positions offers both, in one transaction.
        No fee is charged at expiry, at settlement or at claim. A liquidated position leaves its remaining equity to
        claim the same way.
      </p>

      <h2>A gain the pool could not pay</h2>
      <p>
        If the pool&apos;s USDC is not enough to pay a gain in full when a position is settled or closed early, the part it cannot pay is recorded on the position as <b>unfunded</b>, and the market is marked insolvent. It stays recorded as owed to you: cash the pool receives later (losses paid in, liquidation charges, vested fees) pays it down, first come, through Claim. If that cash never comes, it is not paid, and the market stays insolvent until a program upgrade adds recovery. The mark clears when nothing is unfunded any more.
      </p>
      <Note title="What this means">
        <p>
          There is no insurance fund and no pro-rata recovery. An unfunded gain is paid only if and when the pool
          receives more cash. While a market is insolvent, opens, deposits and LP withdrawals are refused; closes,
          liquidations, settlements and claims go on, each paid from whatever the pool holds at that moment.
        </p>
      </Note>
    </Doc>
  );
}
