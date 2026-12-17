import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { DocsNav } from "@/components/docs/DocsNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import landing from "@/components/landing/Home.module.css";
import styles from "@/components/docs/Docs.module.css";

export const metadata: Metadata = {
  title: { default: "Docs", template: "%s · PerpFunding docs" },
  description: "How PerpFunding's fixed-versus-floating swaps on Phoenix funding work.",
};

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className={landing.page}>
      <a className={landing.skip} href="#main">
        Skip to content
      </a>
      <header className={landing.top}>
        <div className={`${landing.wrap} ${landing.topIn}`}>
          <Wordmark href="/" />
          <span className={styles.section}>Docs</span>
          <div className={landing.topActions}>
            <ThemeToggle />
            <Link className={`${landing.btn} ${landing.primary}`} href="/app">
              Open app
            </Link>
          </div>
        </div>
      </header>
      <div className={landing.wrap}>
        <div className={styles.body}>
          <DocsNav />
          <main id="main" className={styles.main}>
            {children}
          </main>
        </div>
      </div>
      <footer className={landing.foot}>
        <div className={`${landing.wrap} ${landing.footIn}`}>
          <p className={landing.fine}>
            These pages describe the program&apos;s rules at the beta defaults; each market can set its own values, and the
            app shows them. Nothing here is an offer or financial advice. A funding swap is not a guaranteed hedge and
            does not hedge price. LP deposits are at risk.
          </p>
        </div>
      </footer>
    </div>
  );
}
