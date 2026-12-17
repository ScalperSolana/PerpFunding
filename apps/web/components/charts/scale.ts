"use client";

import { useEffect, useRef, useState } from "react";
import { dayMonth, hhmm } from "@/lib/time";

/**
 * Plot geometry for the charts. Floats here only place marks on screen: no number computed here is
 * ever shown as a rate. Rates shown in readouts and tables are formatted from the bigint WAD.
 */

/** WAD per hour to percent per hour, for plotting only. */
export const plotPct = (wad: bigint): number => Number(wad) / 1e16;

/** Round ticks covering [lo, hi], about `count` of them. */
export function niceTicks(
  lo: number,
  hi: number,
  count: number,
): { ticks: number[]; step: number } {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) {
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  }
  return { ticks, step };
}

/** An axis label for a percent value at the precision of `step`: "+0.0020%", "0%", "−0.0040%". */
export function axisPct(v: number, step: number): string {
  let dp = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
  if (Math.abs(Math.round(step * 10 ** dp) - step * 10 ** dp) > 1e-6) dp++;
  if (v === 0) return "0%";
  const s = Math.abs(v).toFixed(Math.min(8, dp));
  return `${v > 0 ? "+" : "−"}${s}%`;
}

const HOUR = 3600;
const STEPS_H = [1, 2, 3, 6, 12, 24, 48, 72, 120, 168, 240];

/** Time ticks between `t0` and `t1` (unix seconds) at most `max` of them, on UTC-aligned hours. */
export function timeTicks(t0: number, t1: number, max: number): { t: number; label: string }[] {
  const spanH = Math.max(1, (t1 - t0) / HOUR);
  const stepH = STEPS_H.find((s) => spanH / s <= max) ?? STEPS_H.at(-1)!;
  const step = stepH * HOUR;
  const out: { t: number; label: string }[] = [];
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) {
    out.push({ t, label: stepH < 24 ? hhmm(t) : dayMonth(t) });
  }
  return out;
}

/** The rendered width of an element, tracked with a ResizeObserver. `fallback` until measured. */
export function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const cw = entries[0]?.contentRect.width;
      if (cw && cw > 0) setW(Math.floor(cw));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}
