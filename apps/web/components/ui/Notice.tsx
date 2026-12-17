import type { ReactNode } from "react";
import styles from "./ui.module.css";

/** An inline notice: a dashed amber frame for status, never an alarm colour. */
export function Notice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={styles.notice} role="note">
      <strong>{title}</strong>
      {children ? <span> {children}</span> : null}
    </div>
  );
}
