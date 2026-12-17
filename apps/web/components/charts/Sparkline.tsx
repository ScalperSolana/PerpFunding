"use client";

import { signedPct, type PrintJson } from "@funding/feed-client";
import { useId, useState } from "react";
import { stamp } from "@/lib/time";
import styles from "./Sparkline.module.css";

const W = 336;
const H = 72;
const PAD_Y = 6;
/** Rendered height of the plot in CSS pixels (Sparkline.module.css `.svg`). */
const SVG_PX = 72;

/**
 * Hand-rolled SVG line of hourly prints, oldest left. One series in the accent colour, a dashed
 * zero line, and a hover crosshair that reads out the hour and the print. The y scale always
 * includes zero so the sign of each print is visible. Only real prints are drawn: a missing hour
 * breaks the line.
 */
export function Sparkline({ prints, label }: { prints: readonly PrintJson[]; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const titleId = useId();
  if (prints.length < 2) return <p className={styles.empty}>Not enough prints to draw.</p>;

  // Plot coordinates only: floats here never feed a number shown as a rate.
  const vals = prints.map((p) => Number(BigInt(p.wad)) / 1e16);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals);
  const span = hi - lo || 1;
  const t0 = prints[0]!.boundary;
  const t1 = prints.at(-1)!.boundary;
  const x = (b: number) => ((b - t0) / Math.max(1, t1 - t0)) * W;
  const y = (v: number) => PAD_Y + (1 - (v - lo) / span) * (H - 2 * PAD_Y);

  let d = "";
  prints.forEach((p, i) => {
    const gap = i > 0 && p.boundary - prints[i - 1]!.boundary > 3600;
    d += `${i === 0 || gap ? "M" : "L"}${x(p.boundary).toFixed(1)} ${y(vals[i]!).toFixed(1)}`;
  });

  const h = hover === null ? null : prints[hover]!;
  const minIdx = vals.indexOf(Math.min(...vals));
  const maxIdx = vals.indexOf(Math.max(...vals));

  return (
    <figure className={styles.figure}>
      <div className={styles.readout} aria-live="off">
        {h ? (
          <>
            <span className="mono">{signedPct(BigInt(h.wad), 6)}%/h</span>
            <span className={styles.dim}>{stamp(h.boundary)}</span>
          </>
        ) : (
          <>
            <span className={styles.dim}>{prints.length} hourly prints, oldest left</span>
          </>
        )}
      </div>
      <svg
        className={styles.svg}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-labelledby={titleId}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
          const target = t0 + f * (t1 - t0);
          let best = 0;
          prints.forEach((p, i) => {
            if (Math.abs(p.boundary - target) < Math.abs(prints[best]!.boundary - target)) best = i;
          });
          setHover(best);
        }}
        onPointerLeave={() => setHover(null)}
      >
        <title id={titleId}>
          {`${label}: ${prints.length} hourly prints from ${stamp(t0)} to ${stamp(t1)}. Lowest ${signedPct(
            BigInt(prints[minIdx]!.wad),
            6,
          )}%/h, highest ${signedPct(BigInt(prints[maxIdx]!.wad), 6)}%/h, last ${signedPct(
            BigInt(prints.at(-1)!.wad),
            6,
          )}%/h.`}
        </title>
        <line
          x1="0"
          x2={W}
          y1={y(0)}
          y2={y(0)}
          className={styles.zero}
          vectorEffect="non-scaling-stroke"
        />
        <path d={d} className={styles.line} vectorEffect="non-scaling-stroke" />
        {h ? (
          <line
            x1={x(h.boundary)}
            x2={x(h.boundary)}
            y1="0"
            y2={H}
            className={styles.cross}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
      {h ? (
        <span
          className={styles.dot}
          style={{
            left: `${(x(h.boundary) / W) * 100}%`,
            top: `calc(var(--readout-h) + ${(y(vals[hover!]!) / H) * SVG_PX}px)`,
          }}
          aria-hidden="true"
        />
      ) : null}
      <figcaption className={styles.caption}>
        <span>{stamp(t0)}</span>
        <span>0 = dashed line</span>
        <span>{stamp(t1)}</span>
      </figcaption>
    </figure>
  );
}
