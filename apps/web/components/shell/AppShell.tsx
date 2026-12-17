"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Mark } from "@/components/brand/Mark";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/ThemeToggle";
import { StatusPill } from "@/components/ui/StatusPill";
import { ConnectWallet } from "@/components/wallet/ConnectWallet";
import { useChain } from "@/lib/client/chain";
import { LEARN, NAV, TAB_COUNT, WALLET, activeHref } from "./nav";
import { StatusStrip } from "./StatusStrip";
import styles from "./AppShell.module.css";

/**
 * The app's frame (research/p6-redesign.md §4 "Layout"): a top bar with the destinations, the
 * network pill, the theme and the wallet; the page; the status strip. Below 900 px the
 * destinations move to a bottom tab bar, with the rest under "More".
 */
export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const active = activeHref(path);
  const [more, setMore] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);

  useEffect(() => setMore(false), [path]);

  // While "More" is open: Escape or a press outside closes it, and Escape returns focus.
  useEffect(() => {
    if (!more) return;
    const sheet = moreRef.current;
    sheet?.querySelector<HTMLElement>("a[href]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMore(false);
        moreButton.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!sheet?.contains(t) && !moreButton.current?.contains(t)) setMore(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [more]);

  const { network } = useChain();
  // On a test network the live curve is a tab of Trade (Q127), so the standalone Curve page,
  // whose quotes are indicative, leaves the navigation; before launch it stays.
  const nav = network ? [...NAV.filter((n) => n.href !== "/app/curve"), WALLET] : NAV;
  const tabs = nav.slice(0, TAB_COUNT);
  const rest = nav.slice(TAB_COUNT);
  const restActive = rest.some((n) => n.href === active);

  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#content">
        Skip to content
      </a>
      <header className={styles.topbar}>
        <span className={styles.brand}>
          <Wordmark href="/" />
        </span>
        <Link href="/app" className={styles.mobileMark} aria-label="PerpFunding markets">
          <Mark size={26} />
        </Link>
        <nav className={styles.nav} aria-label="App">
          {nav.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={styles.navItem}
              aria-current={n.href === active ? "page" : undefined}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className={styles.topActions}>
          <StatusPill />
          <ThemeToggle />
          <ConnectWallet />
        </div>
      </header>

      <main id="content" className={styles.content}>
        {children}
      </main>
      <StatusStrip />

      <nav className={styles.tabbar} aria-label="App, mobile">
        {tabs.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className={styles.tab}
            aria-current={n.href === active ? "page" : undefined}
          >
            {n.icon}
            <span>{n.label}</span>
          </Link>
        ))}
        <button
          ref={moreButton}
          type="button"
          className={styles.tab}
          aria-expanded={more}
          aria-controls="app-more"
          data-active={restActive || undefined}
          onClick={() => setMore((v) => !v)}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M3.5 8h.01M8 8h.01M12.5 8h.01"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
          <span>More</span>
        </button>
      </nav>
      {more ? (
        <div ref={moreRef} id="app-more" className={styles.moreSheet}>
          {[...rest, ...LEARN].map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={styles.moreItem}
              aria-current={n.href === active ? "page" : undefined}
            >
              {n.icon}
              {n.label}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
