"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { DOCS } from "@/lib/docs";
import styles from "./Docs.module.css";

/** The docs' table of contents, with the page being read marked. */
export function DocsNav() {
  const path = usePathname();
  const ref = useRef<HTMLElement>(null);
  // On a phone the list is one scrolling row: bring the page being read into view.
  useEffect(() => {
    const nav = ref.current;
    const cur = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !cur || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;
  }, [path]);
  return (
    <nav ref={ref} className={styles.toc} aria-label="Docs">
      <p className={styles.tocHead}>Docs</p>
      <ol>
        {DOCS.map((d) => (
          <li key={d.href}>
            <Link href={d.href} aria-current={path === d.href ? "page" : undefined}>
              {d.title}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
