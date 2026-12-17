import type { Metadata } from "next";
import { Doc, Note } from "@/components/docs/Doc";
import { docPage } from "@/lib/docs";

const page = docPage("/docs/test-network");
export const metadata: Metadata = { title: page.title, description: page.summary };

export default function TestNetworkDoc() {
  return (
    <Doc href={page.href}>
      <Note title="Test USDC has no value">
        <p>
          On a test network the program is built from the same code as for launch, with test settings: the USDC is a test token minted for testing, the prints come from a test copy of the rate source (relayed from Phoenix or written by a test feed) rather than from Phoenix&apos;s own account, and a market&apos;s parameters may differ from the beta defaults. Nothing on a test network carries over to launch.
        </p>
      </Note>

      <h2>A wallet</h2>
      <p>
        Connect any Solana wallet that supports the test network, or use the <b>PerpFunding test wallet</b>: a
        throwaway key the app creates and keeps in this browser only. It is offered on test networks only, never on
        mainnet.
      </p>
      <ul>
        <li>Anyone with access to this browser can use it. Never send real funds to it.</li>
        <li>
          On the Wallet page you can show its key, to import it elsewhere, or forget it. Forgetting deletes the key
          from this browser; its test funds stay on-chain at its address, out of reach without the key.
        </li>
        <li>The app remembers which wallet you connected and reconnects it after a reload.</li>
      </ul>

      <h2>Test funds</h2>
      <p>
        The faucet on the Wallet page sends 10,000 test USDC and 0.05 SOL for transaction fees, and creates your test
        USDC account if you have none. It gives each wallet one grant a day, and limits grants per connection and in
        total each day; the button says when you can ask again. These limits are for the test network and may change.
      </p>

      <h2>What to try</h2>
      <ol>
        <li>On Pool, deposit some test USDC. All your shares in that pool are then locked for 24 hours.</li>
        <li>On Trade, open a Long or Short Floating position and watch its accrued result as prints are applied.</li>
        <li>On Positions, add or remove margin, close early, or settle and claim after the expiry.</li>
        <li>On Hedge, read a Phoenix account and see the swap that would bring its funding close to a fixed rate until an expiry. It is not a guaranteed hedge, and it does not hedge price.</li>
      </ol>
      <p>
        Every action is one transaction you sign in your wallet. While one is confirming, the app keeps the other
        buttons off and says which transaction it is waiting for.
      </p>
    </Doc>
  );
}
