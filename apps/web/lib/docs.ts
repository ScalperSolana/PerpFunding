/** The /docs pages in reading order (Q54: a docs site before the public testnet). */
export interface DocPage {
  href: string;
  title: string;
  /** One line for the index and the page's description. */
  summary: string;
}

export const DOCS: readonly DocPage[] = [
  {
    href: "/docs",
    title: "Overview",
    summary: "What PerpFunding is, and the four things to know first.",
  },
  {
    href: "/docs/swap",
    title: "The funding-rate swap",
    summary: "Prints, the fixed rate, Long and Short Floating, and how a position gains or loses.",
  },
  {
    href: "/docs/margin",
    title: "Margin and liquidation",
    summary:
      "Initial and maintenance margin, adding and removing margin, closing early, liquidation.",
  },
  {
    href: "/docs/pool",
    title: "The pool",
    summary:
      "The counterparty to every position: deposits, the 24 hour lock, fees, cover and withdrawals.",
  },
  {
    href: "/docs/late-hour",
    title: "When the feed is late",
    summary:
      "Pending prints, the held Close and Withdraw, the worst-case offer, and a frozen market.",
  },
  {
    href: "/docs/settlement",
    title: "Settlement and claim",
    summary: "What happens at expiry, settling and claiming, and a gain the pool could not pay.",
  },
  {
    href: "/docs/test-network",
    title: "The test network",
    summary:
      "Trying the app with test USDC: the test wallet, the faucet, and what differs from launch.",
  },
];

export function docPage(href: string): DocPage {
  const p = DOCS.find((d) => d.href === href);
  if (!p) throw new Error(`no docs page ${href}`);
  return p;
}
