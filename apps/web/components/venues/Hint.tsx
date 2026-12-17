"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./Venues.module.css";

/**
 * A label's explanation: a small "i" button that opens a short note on click, tap or Enter, and
 * closes on Escape or a press outside. The same note is in the page's footnotes, so nothing is
 * only in the popover.
 */
export function Hint({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span ref={root} className={styles.hint}>
      <button
        ref={button}
        type="button"
        className={styles.hintButton}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <circle cx="6" cy="6" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.1" />
          <path
            d="M6 5.2v3.3M6 3.4v.01"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <span id={id} role="note" className={styles.hintPanel} hidden={!open}>
        {children}
      </span>
    </span>
  );
}
