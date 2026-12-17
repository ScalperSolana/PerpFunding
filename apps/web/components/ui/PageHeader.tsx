import type { ReactNode } from "react";
import styles from "./ui.module.css";

export function PageHeader({
  title,
  lead,
  aside,
  compact = false,
}: {
  title: string;
  lead?: ReactNode;
  aside?: ReactNode;
  /** One line, the lead cut to it and hidden on phones (redesign A5). Only for a lead that
   * carries nothing the page does not say again. */
  compact?: boolean;
}) {
  return (
    <header className={styles.pageHeader} data-compact={compact ? "" : undefined}>
      <div>
        <h1 className={styles.pageTitle}>{title}</h1>
        {lead ? (
          <p className={styles.pageLead} title={typeof lead === "string" ? lead : undefined}>
            {lead}
          </p>
        ) : null}
      </div>
      {aside ? <div className={styles.pageAside}>{aside}</div> : null}
    </header>
  );
}
