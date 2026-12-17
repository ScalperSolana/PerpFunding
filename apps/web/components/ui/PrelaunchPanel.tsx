import type { ReactNode } from "react";
import styles from "./ui.module.css";

/**
 * The honest empty state of a screen that needs the PerpFunding program (pool and positions, P4),
 * which is not built or deployed. Shows no sample numbers.
 */
export function PrelaunchPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.panel}>
      <h2 className={styles.panelTitle}>{title}</h2>
      <div className={styles.panelBody}>{children}</div>
    </section>
  );
}
