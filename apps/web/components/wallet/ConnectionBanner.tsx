"use client";

import { useEffect, useRef } from "react";
import { useChain } from "@/lib/client/chain";
import { positionsChanged } from "@/lib/client/events";
import styles from "./PendingTxCheck.module.css";

/**
 * When the network stops answering (review M3; plan §6 "RPC down"): says so, greys every
 * figure on the page (they are the last ones read, not live) and the screens disable their
 * actions through `useChain().stale`. Clears itself at the next good read.
 */
export function ConnectionBanner() {
  const { network, stale, error } = useChain();
  const was = useRef(false);
  useEffect(() => {
    // Back from a lost connection: re-read the wallet's positions, LP position and balances at
    // once, so their own failed reads clear with the banner instead of up to 10 s later.
    if (was.current && !stale) positionsChanged();
    was.current = stale;
    // On the body, so the status strip outside main greys too (review 2, R2-L5).
    for (const el of [document.getElementById("content"), document.body]) {
      if (!el) continue;
      if (stale) el.setAttribute("data-stale", "");
      else el.removeAttribute("data-stale");
    }
  }, [stale]);
  if (!network || !stale) return null;
  return (
    <p className={styles.lost} role="alert">
      Connection to {network.name} lost. The figures below are the last ones read and are greyed out; actions are
      off until the network answers again.{error ? ` (${error})` : ""}
    </p>
  );
}
