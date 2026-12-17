"use client";

import { feedBadge, freezeTime, lastBoundary, pending, type Market } from "@funding/sdk";
import { useEffect, useId, useRef, useState } from "react";
import { duration, stamp } from "@/lib/time";
import styles from "./ui.module.css";
import own from "./FeedBadge.module.css";

/**
 * Feed-status badge (06 §6.5). Its four states (Live, Late, Paused, Frozen) come from a `Market`
 * account and the cluster's clock ("live", on a test network). Before deployment no `Market`
 * account exists, so the state is "prelaunch" (open question Q49).
 *
 * The badge is a button. 06 §6.5: clicking it shows `last_k`, the last applied boundary, the last
 * sync time and, when late, the time until the market can be frozen. Before launch it explains
 * that there is nothing to report yet and what it will show.
 */
/** `stale`: the network has not answered for a while, so the badge cannot say Live (review M3). */
export type FeedState = { kind: "prelaunch" } | { kind: "live"; market: Market; now: bigint; stale?: boolean };

export function FeedBadge({ state }: { state: FeedState }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  switch (state.kind) {
    case "live": {
      const { market: m, now } = state;
      const b = state.stale ? "Stale" : feedBadge(m, now);
      const p = pending(m, now);
      const last = Number(lastBoundary(m));
      const late = p > 0 ? Number(now) - (last + 3600) : 0;
      const freeze = Number(freezeTime(m)) - Number(now);
      return (
        <span ref={rootRef} className={own.root}>
          <button
            ref={buttonRef}
            type="button"
            className={`${styles.badge} ${own.button}`}
            data-badge={b}
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
          >
            <i aria-hidden="true" />
            {b}
            {b === "Late" ? ` ${duration(late)}` : ""}
          </button>
          <span id={panelId} role="region" aria-label="Feed status" className={own.panel} hidden={!open}>
            <span>
              Prints applied: <b>{m.lastK}</b>
            </span>
            <span>
              Last applied hour: <b>{stamp(last)}</b>
            </span>
            <span>
              Last sync: <b>{m.lastSyncTs > 0n ? stamp(Number(m.lastSyncTs)) : "none yet"}</b>
            </span>
            {p > 0 && m.status !== "Frozen" ? (
              <span>
                {p} print{p > 1 ? "s" : ""} pending. Anyone can sync. If no print is applied, the
                market can be frozen in <b>{duration(freeze)}</b>.
              </span>
            ) : null}
            {b === "Frozen" ? <span>The market is frozen: positions settle and claim.</span> : null}
          </span>
        </span>
      );
    }
    case "prelaunch":
      return (
        <span ref={rootRef} className={own.root}>
          <button
            ref={buttonRef}
            type="button"
            className={`${styles.badge} ${styles.badgeIdle} ${own.button}`}
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
          >
            <i aria-hidden="true" />
            No market on-chain
          </button>
          <span
            id={panelId}
            role="region"
            aria-label="Feed status"
            className={own.panel}
            hidden={!open}
          >
            <strong>No PerpFunding market exists on-chain yet.</strong>
            <span>
              So there is no protocol feed to report on. Every rate in the app today is
              Phoenix&apos;s own published print, read from its public API.
            </span>
            <span>
              After launch this badge reads the market&apos;s on-chain account and the clock, never
              an API, and shows one of: <b>Live</b> (every finished hour&apos;s print is applied),{" "}
              <b>Late</b> with the time since the hour ended, <b>Paused</b> or <b>Frozen</b>.
              Clicking it will then show the prints applied so far, the last applied hour, the last
              sync time and, when late, the time until the market can be frozen.
            </span>
          </span>
        </span>
      );
  }
}
