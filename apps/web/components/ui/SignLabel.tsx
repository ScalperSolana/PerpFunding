import styles from "./ui.module.css";

/** Shown wherever a rate is shown (06 §6.5). */
export function SignLabel() {
  return <p className={styles.signLabel}>Positive: Phoenix longs pay shorts.</p>;
}
