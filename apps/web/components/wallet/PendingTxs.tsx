"use client";

import type { Signature } from "@solana/kit";
import { useEffect, useRef, useState } from "react";
import { useChain } from "@/lib/client/chain";
import { positionsChanged } from "@/lib/client/events";
import {
  claimPending,
  dismissNote,
  markUnknown,
  releasePending,
  settlePending,
  usePending,
  usePendingNotes,
} from "@/lib/client/pending";
import { checkSignatureOnce, confirmSignature, OUTCOME, UNKNOWN_TEXT, type Confirmation } from "@/lib/client/tx";
import styles from "./PendingTxCheck.module.css";

/** The shortest check of an entry still confirming after a reload. */
const CHECK_MS = 60_000;
/** As long as the sending page would have held it (N1): `maxMs` of confirmSignature. */
const HOLD_MS = 300_000;
/** Unknown entries are searched again after 30 s, 60 s, 120 s, then every 5 minutes (N2). */
const backoff = (n: number) => Math.min(30_000 * 2 ** n, 300_000);

/**
 * The page-wide note of the wallet's open transactions, above every screen (review 2, R2-M2):
 * which one is confirming (sends are off on every screen meanwhile), which could not be told
 * yet, and what became of each. It also checks the ones no running send is confirming: those
 * from before a reload, and the unknown ones, again every 30 s until each settles.
 */
export function PendingTxs() {
  const { network, rpc, refresh } = useChain();
  const all = usePending();
  const mine = network ? all.filter((p) => p.network === network.name) : [];
  const done = usePendingNotes();
  const [tick, setTick] = useState(0);

  // When each unknown entry is next searched, and how many searches it has had; kept outside the
  // effect, whose runs follow the store.
  const rest = useRef(new Map<string, number>());
  const tries = useRef(new Map<string, number>());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  useEffect(() => {
    if (!network || !rpc) return;
    for (const p of all) {
      if (p.network !== network.name || (rest.current.get(p.signature) ?? 0) > Date.now()) continue;
      if (!claimPending(p.signature)) continue;
      const height = p.lastValidBlockHeight === null ? null : BigInt(p.lastValidBlockHeight);
      // Still confirming (after a reload): keep the hold until the time the sending page would
      // have held it, or until its expiry height passes, whichever comes first (N1). Unknown:
      // one history search, then rest with backoff.
      const check: Promise<Confirmation> =
        p.state === "confirming"
          ? confirmSignature(rpc, p.signature as Signature, height, Math.max(CHECK_MS, p.at + HOLD_MS - Date.now()))
          : checkSignatureOnce(rpc, p.signature as Signature, height);
      void check.then((r) => {
        if (r.kind === "unknown") {
          const n = tries.current.get(p.signature) ?? 0;
          tries.current.set(p.signature, n + 1);
          const wait = backoff(n);
          rest.current.set(p.signature, Date.now() + wait);
          timers.current.push(setTimeout(() => setTick((k) => k + 1), wait + 100));
          markUnknown(p.signature);
          return;
        }
        rest.current.delete(p.signature);
        tries.current.delete(p.signature);
        settlePending(p.signature, OUTCOME[r.kind]);
        refresh();
        positionsChanged();
      });
    }
  }, [all, network, rpc, refresh, tick]);

  if (mine.length === 0 && done.length === 0) return null;
  return (
    <div role="status">
      {mine.map((p) => (
        <p key={p.signature} className={styles.note}>
          <span>
            {p.state === "confirming"
              ? `${p.label}: confirming (${p.signature.slice(0, 8)}…). Sending is off until it settles.`
              : `${p.label} (${p.signature.slice(0, 8)}…): ${UNKNOWN_TEXT}`}
          </span>
          {p.state === "unknown" ? (
            <button type="button" aria-label="Stop showing" onClick={() => forget(p.signature)}>
              ×
            </button>
          ) : null}
        </p>
      ))}
      {done.map((d) => (
        <p key={d.id} className={styles.note}>
          <span>{d.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => dismissNote(d.id)}>
            ×
          </button>
        </p>
      ))}
    </div>
  );
}

function forget(signature: string) {
  releasePending(signature);
  settlePending(signature);
}
