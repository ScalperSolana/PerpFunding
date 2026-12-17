import Link from "next/link";
import { Mark } from "./Mark";
import styles from "./Wordmark.module.css";

/** Mark plus the name. "Funding" carries the accent. */
export function Wordmark({ href = "/", size = 28 }: { href?: string; size?: number }) {
  return (
    <Link href={href} className={styles.wordmark} aria-label="PerpFunding home">
      <Mark size={size} />
      <span className={styles.name}>
        Perp<span className={styles.accent}>Funding</span>
      </span>
    </Link>
  );
}
