"use client";

import { useEffect, useRef } from "react";
import { reducedMotion } from "@/lib/client/motion";

/**
 * A figure that changed flashes once in the direction it moved (`.flash-up`, `.flash-down` in
 * globals.css; design system §6 "Live"). `value` is the figure as a comparable bigint; the first
 * value, a missing value, an unchanged value and a value of another subject (`of`) never flash,
 * so motion only marks a real change.
 * Returns the ref to put on the element that flashes.
 */
export function useFlash<T extends HTMLElement = HTMLSpanElement>(
  value: bigint | null,
  /** What the figure is of (a market, a ticket's inputs): when it changes the new value is a
   * different figure, not a move, and does not flash. */
  of = "",
) {
  const ref = useRef<T>(null);
  const last = useRef<bigint | null>(null);
  const subject = useRef(of);
  useEffect(() => {
    const prev = subject.current === of ? last.current : null;
    subject.current = of;
    last.current = value;
    const el = ref.current;
    if (!el || prev === null || value === null || prev === value || reducedMotion()) return;
    el.classList.remove("flash-up", "flash-down");
    void el.offsetWidth; // restart the animation
    el.classList.add(value > prev ? "flash-up" : "flash-down");
  }, [value, of]);
  return ref;
}
