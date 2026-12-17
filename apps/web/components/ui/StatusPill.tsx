"use client";

import { useChain } from "@/lib/client/chain";
import styles from "./ui.module.css";

/**
 * The network pill of the top bar. Before deployment there is no PerpFunding program on any
 * network, so it says so; on a test network it names it and that its USDC is a test token.
 */
export function StatusPill() {
  const { network, error, stale } = useChain();
  if (!network) {
    return (
      <span className={styles.pill} title="No PerpFunding program is deployed on any network yet.">
        <i className={styles.pillDot} aria-hidden="true" />
        Pre-launch
        <span className={styles.pillSub}>no program deployed</span>
      </span>
    );
  }
  const name = network.name === "localnet" ? "Localnet" : "Devnet";
  return (
    <span
      className={styles.pill}
      title={error ?? `Test network (${network.name}). Test USDC has no value.`}
    >
      <i className={styles.pillDot} aria-hidden="true" data-error={error || stale ? "" : undefined} />
      {name}
      <span className={styles.pillSub}>test USDC</span>
    </span>
  );
}
