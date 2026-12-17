"use client";

// Motion helpers: an eased tween on requestAnimationFrame, a size observer and in-view flags.
// Every one honours prefers-reduced-motion by jumping to the end state.
//
// Ported from Opstra `packages/web/lib/client/motion.ts` (commit `8f046b6`), unchanged but for
// this header (ADR-0002).

import { useEffect, useState, type RefObject } from "react";

export const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Calls `step` once a frame with the eased progress, 0 to 1, for `ms`; returns a cancel.
 * With reduced motion it calls `step(1)` once.
 */
export function tween(ms: number, step: (t: number) => void, ease = easeOut): () => void {
  if (reducedMotion() || ms <= 0) {
    step(1);
    return () => undefined;
  }
  let raf = 0;
  const t0 = performance.now();
  const frame = (now: number) => {
    const t = Math.min(1, (now - t0) / ms);
    step(ease(t));
    if (t < 1) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

/** The element's content size, kept current; null until it is first measured. */
export function useSize(ref: RefObject<Element | null>): { w: number; h: number } | null {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (!e) return;
      const w = Math.round(e.contentRect.width);
      const h = Math.round(e.contentRect.height);
      setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** True from the first time the element is at least `ratio` in view (true at once without IO). */
export function useSeen(ref: RefObject<Element | null>, ratio = 0.25): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (!("IntersectionObserver" in window)) {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: ratio },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, ratio, seen]);
  return seen;
}

/** True while the element is in or near the viewport: pauses polling off screen. */
export function useVisible(ref: RefObject<Element | null>): boolean {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => e && setOn(e.isIntersecting), {
      rootMargin: "200px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return on;
}
