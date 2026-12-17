import Link from "next/link";
import type { ReactNode } from "react";
import { DOCS, docPage } from "@/lib/docs";
import styles from "./Docs.module.css";

/** One docs page: its title and summary from lib/docs.ts, the body, and the previous and next pages. */
export function Doc({ href, children }: { href: string; children: ReactNode }) {
  const page = docPage(href);
  const i = DOCS.indexOf(page);
  const prev = DOCS[i - 1];
  const next = DOCS[i + 1];
  return (
    <article className={styles.doc}>
      <header>
        <h1 className={styles.h1}>{page.title}</h1>
        <p className={styles.lead}>{page.summary}</p>
      </header>
      {children}
      <nav className={styles.pager} aria-label="Previous and next">
        {prev ? (
          <Link href={prev.href}>
            <span>Previous</span>
            {prev.title}
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={next.href} className={styles.next}>
            <span>Next</span>
            {next.title}
          </Link>
        ) : null}
      </nav>
    </article>
  );
}

/** A boxed note: the disclosures, or a rule the program enforces. */
export function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className={styles.note}>
      <p className={styles.noteHead}>{title}</p>
      {children}
    </aside>
  );
}
