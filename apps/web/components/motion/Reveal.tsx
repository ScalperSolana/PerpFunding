"use client";

// Scroll reveals. Elements marked `data-reveal` fade and rise into place the first time they
// enter the viewport, staggered by their `--i` (app/globals.css, "Motion"). Without JavaScript,
// with reduced motion, or for anything already on screen when the page loads, nothing is hidden:
// the hidden state only applies under `html[data-motion]`, which this sets after marking what is
// already in view as shown.
//
// Ported from Opstra `packages/web/components/landing/Reveal.tsx` (commit `8f046b6`), with the
// import path changed (ADR-0002).

import { useEffect } from "react";

import { reducedMotion } from "@/lib/client/motion";

export function Reveal() {
  useEffect(() => {
    if (reducedMotion() || !("IntersectionObserver" in window)) return;
    const root = document.documentElement;
    const els = [...document.querySelectorAll<HTMLElement>("[data-reveal]")];
    const fold = window.innerHeight;
    for (const el of els) if (el.getBoundingClientRect().top < fold) el.dataset.shown = "";
    root.dataset.motion = "";
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.shown = "";
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    for (const el of els) if (el.dataset.shown === undefined) io.observe(el);
    return () => {
      io.disconnect();
      delete root.dataset.motion;
    };
  }, []);
  return null;
}
