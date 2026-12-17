"use client";

// A number that counts to its value: from zero the first time it is shown, then from the last
// value it showed. It writes the text directly each frame, so React renders it once per value.
// `value` is a plot-level float; the caller formats it (amounts stay exact in the caller).
//
// Ported from Opstra `packages/web/components/landing/CountUp.tsx` (commit `8f046b6`), with the
// import path and the class name changed (ADR-0002).

import { useEffect, useRef } from "react";

import { tween } from "@/lib/client/motion";

interface Props {
  value: number;
  format: (n: number) => string;
  /** Start counting only once this is true (the section is in view). */
  run?: boolean;
  ms?: number;
  className?: string;
}

export function CountUp({ value, format, run = true, ms = 800, className }: Props) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef<number | null>(null);
  useEffect(() => {
    if (!run) return;
    const from = shown.current ?? 0;
    if (from === value) return;
    return tween(ms, (t) => {
      const v = from + (value - from) * t;
      shown.current = v;
      if (el.current) el.current.textContent = format(v);
    });
  }, [value, run, ms, format]);
  return (
    <span ref={el} className={`num ${className ?? ""}`}>
      {format(shown.current ?? 0)}
    </span>
  );
}
