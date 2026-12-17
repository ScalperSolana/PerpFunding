import type { ReactNode } from "react";
import styles from "@/components/shell/AppShell.module.css";

/**
 * Remounted on every navigation inside the app (a Next.js template), so each screen settles in
 * with one short fade and rise (design system §6, 320 ms). Reduced motion shows it at once.
 */
export default function Template({ children }: { children: ReactNode }) {
  return <div className={styles.route}>{children}</div>;
}
