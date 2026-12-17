"use client";

import { boundaryAt, nextBoundary } from "@funding/feed-client";
import { useChain } from "@/lib/client/chain";
import { useLatestPrint } from "@/lib/client/funding";
import { useNow } from "@/lib/client/useNow";
import { duration, hhmm, hhmmss, stamp } from "@/lib/time";
import styles from "./StatusStrip.module.css";

/**
 * Bottom strip: UTC clock, Phoenix's last print and its age, the next boundary, and on a test
 * network that network's own clock (moved on purpose on localnet). When an hour has
 * ended and its print has not appeared, it says the print is awaited; it never estimates it.
 *
 * On a test network every "next print" is on the network's clock, as the app's screens are;
 * Phoenix's figures are labelled mainnet, since its clock is the real one.
 */
export function StatusStrip() {
  const now = useNow();
  const last = useLatestPrint();
  const { network, snapshot } = useChain();

  return (
    <footer className={styles.strip} aria-label="Status">
      <span className={styles.item}>
        <span className="num">{now === null ? "--:--:--" : hhmmss(now)}</span> UTC
      </span>
      <span className={styles.item}>
        {last === null ? (
          "Phoenix last print unavailable"
        ) : (
          <>
            {network ? "Phoenix mainnet last print" : "Phoenix last print"} <b className="num">{hhmm(last.boundary)} UTC</b>
            {now !== null ? (
              <span className={styles.dim}> · settled {duration(now - last.ts)} ago</span>
            ) : null}
          </>
        )}
      </span>
      {now !== null && last !== null && boundaryAt(now) > last.boundary ? (
        <span className={styles.item}>
          <b className="num">{hhmm(boundaryAt(now))} UTC</b> print awaited
        </span>
      ) : null}
      {now !== null && !network ? (
        <span className={styles.item}>
          Next print boundary <b className="num">{hhmm(nextBoundary(now))} UTC</b>
          <span className={styles.dim}> · in {duration(nextBoundary(now) - now)}</span>
        </span>
      ) : null}
      {network && snapshot ? (
        <span className={styles.item}>
          {network.name} clock <b className="num">{stamp(Number(snapshot.now))}</b>
          <span className={styles.dim}>
            {" "}
            · next print in {duration(nextBoundary(Number(snapshot.now)) - Number(snapshot.now))} · slot{" "}
            {snapshot.slot.toString()}
          </span>
        </span>
      ) : null}
      <span className={`${styles.item} ${styles.source}`}>
        {network ? "Phoenix prints: Phoenix API, external" : "Source: Phoenix API, external"}
      </span>
    </footer>
  );
}
