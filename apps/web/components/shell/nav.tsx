import type { ReactNode } from "react";

export interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
}

const I = ({ d }: { d: string }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path
      d={d}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** Top-level destinations (research/p6-redesign.md §4): Markets is the app's home. */
export const NAV: readonly NavItem[] = [
  {
    href: "/app",
    label: "Markets",
    icon: <I d="M2.5 2.5h4.5v4.5H2.5ZM9 2.5h4.5v4.5H9ZM2.5 9h4.5v4.5H2.5ZM9 9h4.5v4.5H9Z" />,
  },
  {
    href: "/app/trade",
    label: "Trade",
    icon: <I d="M2.5 5.5h10l-2.5-2.5M13.5 10.5h-10l2.5 2.5" />,
  },
  { href: "/app/positions", label: "Positions", icon: <I d="M2.5 4h11M2.5 8h11M2.5 12h7" /> },
  {
    href: "/app/pool",
    label: "Pool",
    icon: (
      <I d="M2.5 6c0-1.4 2.5-2.5 5.5-2.5s5.5 1.1 5.5 2.5-2.5 2.5-5.5 2.5S2.5 7.4 2.5 6Zm0 0v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5V6" />
    ),
  },
  {
    href: "/app/curve",
    label: "Curve",
    icon: <I d="M2.5 13.5V2.5M2.5 13.5h11M4.5 11c2-5 5-6.5 8.5-7" />,
  },
  {
    href: "/app/venues",
    label: "Venues",
    icon: <I d="M2.5 13.5h11M4 13.5V8M8 13.5V4M12 13.5V6.5M2.5 6.5h11" />,
  },
  {
    href: "/app/spreads",
    label: "Spread",
    icon: <I d="M2.5 4.5h11M2.5 11.5h11M8 5.5v5M6.5 7 8 5.5 9.5 7M6.5 9 8 10.5 9.5 9" />,
  },
  {
    href: "/app/arbitrage",
    label: "Arbitrage",
    icon: <I d="M3 5.5h9l-2.5-2.5M13 10.5H4l2.5 2.5M8 2.5v11" />,
  },
  {
    href: "/app/hedge",
    label: "Hedge",
    icon: <I d="M8 2 13 4v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4Z" />,
  },
  {
    href: "/app/carry",
    label: "Carry",
    icon: <I d="M4.5 7.5v-2a3.5 3.5 0 0 1 7 0v2M3.5 7.5h9v6h-9ZM8 10v1.5" />,
  },
];

/** On a test network only: balances, the faucet and the test wallet. */
export const WALLET: NavItem = {
  href: "/app/wallet",
  label: "Wallet",
  icon: <I d="M2.5 4.5h11v8h-11ZM2.5 6.5h11M10.5 9.5h1" />,
};

/** The first four are the mobile tab bar; the rest go under "More". */
export const TAB_COUNT = 4;

export const LEARN: readonly NavItem[] = [
  {
    href: "/#how",
    label: "How it works",
    icon: <I d="M3 2.5h7.5L13 5v8.5H3ZM5.5 7h5M5.5 9.5h5M5.5 12h3" />,
  },
  {
    href: "/docs",
    label: "Docs",
    icon: (
      <I d="M2.5 3.5c2-1 4-1 5.5 0v10c-1.5-1-3.5-1-5.5 0ZM13.5 3.5c-2-1-4-1-5.5 0v10c1.5-1 3.5-1 5.5 0Z" />
    ),
  },
];

/** The item whose route the path is in (Markets only for exactly /app). */
export function activeHref(path: string): string | undefined {
  if (path === "/app") return "/app";
  if (path === WALLET.href) return WALLET.href;
  return NAV.find((n) => n.href !== "/app" && (path === n.href || path.startsWith(`${n.href}/`)))
    ?.href;
}
