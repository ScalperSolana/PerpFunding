"use client";

import { type CurveRow, type MeanJson } from "@funding/feed-client";
import { useId, useState, type KeyboardEvent } from "react";
import { Annual } from "@/components/markets/Annual";
import { RateFigure } from "@/components/ui/RateFigure";
import { dayMonth } from "@/lib/time";
import { axisPct, niceTicks, plotPct, useWidth } from "./scale";
import styles from "./Charts.module.css";

const M = { l: 72, r: 14, t: 14, b: 34 };

export interface CurvePoint {
  row: CurveRow;
  /** Phoenix's mean over the same number of hours behind the last print. */
  trailing: MeanJson;
}

/**
 * Term structure of the indicative curve: fixed rate per hour against days to expiry. Long
 * Floating (pays fixed, circles) and Short Floating (receives fixed, squares) as two lines, the
 * anchor dashed, and Phoenix's real mean over the same number of days behind as hollow diamonds.
 * Identity is carried by marker shape and the legend as well as colour.
 */
export function CurveChart({
  points,
  anchor,
  cap,
  label,
}: {
  points: readonly CurvePoint[];
  anchor: bigint;
  cap: bigint;
  label: string;
}) {
  const [wrapRef, width] = useWidth<HTMLDivElement>(760);
  const [hover, setHover] = useState<number | null>(null);
  const [kbd, setKbd] = useState(false);
  const helpId = useId();

  if (points.length === 0) return <p className={styles.empty}>No expiries.</p>;

  const h = width < 520 ? 240 : 320;
  const pw = Math.max(40, width - M.l - M.r);
  const ph = h - M.t - M.b;
  // The y scale fits the quotes, the anchor and the trailing means; it need not include zero (each
  // value carries its sign in the readout and the table). The zero line is drawn when in view.
  const vals: number[] = [plotPct(anchor)];
  for (const p of points) {
    vals.push(plotPct(p.row.long.rate), plotPct(p.row.short.rate));
    if (p.trailing.wad !== null) vals.push(plotPct(BigInt(p.trailing.wad)));
  }
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  const pad = (hi - lo) * 0.08 || 0.0005;
  lo -= pad;
  hi += pad;
  const { ticks, step } = niceTicks(lo, hi, h < 260 ? 5 : 6);
  lo = Math.min(lo, ticks[0] ?? lo);
  hi = Math.max(hi, ticks.at(-1) ?? hi);
  const capPct = plotPct(cap);
  /** Marker half-size: smaller on a narrow plot, where 30 expiries sit close together. */
  const k = width < 520 ? 3.5 : 4.5;

  const d0 = points[0]!.row.expiry.prints;
  const d1 = points.at(-1)!.row.expiry.prints;
  const x = (prints: number) => M.l + ((prints - d0) / Math.max(1, d1 - d0)) * pw;
  const y = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * ph;

  const path = (f: (p: CurvePoint) => bigint) =>
    points
      .map(
        (p, i) =>
          `${i ? "L" : "M"}${x(p.row.expiry.prints).toFixed(1)} ${y(plotPct(f(p))).toFixed(1)}`,
      )
      .join("");
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(pw / 70))));

  const onKey = (e: KeyboardEvent) => {
    const last = points.length - 1;
    const cur = hover ?? 0;
    const move: Record<string, number> = {
      ArrowLeft: cur - 1,
      ArrowRight: cur + 1,
      Home: 0,
      End: last,
    };
    const next = move[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setKbd(true);
    setHover(Math.min(last, Math.max(0, next)));
  };

  const hp = hover === null ? null : points[hover]!;

  return (
    <figure className={styles.figure}>
      <div className={styles.toolbar}>
        <div className={styles.readout} aria-live={kbd ? "polite" : "off"} aria-atomic="true">
          {hp ? (
            <>
              <span className={styles.readoutTime}>
                {dayMonth(hp.row.expiry.boundary)} 00:00 UTC · {hp.row.expiry.prints} prints
              </span>
              <span className="muted">Long pays, per hour</span>
              <RateFigure wad={hp.row.long.rate} />
              <Annual wad={hp.row.long.rate} className="muted" />
              <span className="muted">Short receives</span>
              <RateFigure wad={hp.row.short.rate} />
              <Annual wad={hp.row.short.rate} className="muted" />
              {hp.trailing.wad !== null ? (
                <>
                  <span className="muted">Phoenix mean, same hours behind</span>
                  <RateFigure wad={BigInt(hp.trailing.wad)} />
                  <Annual wad={BigInt(hp.trailing.wad)} className="muted" />
                </>
              ) : null}
            </>
          ) : (
            <span className="muted">
              {points.length} expiries, {d0} to {d1} prints away. Hover or use the arrow keys to
              read one; the table below lists every value.
            </span>
          )}
        </div>
      </div>

      <div
        ref={wrapRef}
        className={styles.plot}
        tabIndex={0}
        role="group"
        aria-roledescription="chart"
        aria-label={label}
        aria-describedby={helpId}
        onKeyDown={onKey}
        onFocus={() => setHover((v) => v ?? 0)}
        onBlur={() => {
          setHover(null);
          setKbd(false);
        }}
        onPointerMove={(e) => {
          setKbd(false);
          const r = e.currentTarget.getBoundingClientRect();
          const f = Math.min(1, Math.max(0, (e.clientX - r.left - M.l) / pw));
          const target = d0 + f * (d1 - d0);
          let best = 0;
          points.forEach((p, i) => {
            const dist = Math.abs(p.row.expiry.prints - target);
            if (dist < Math.abs(points[best]!.row.expiry.prints - target)) best = i;
          });
          setHover(best);
        }}
        onPointerLeave={() => setHover(null)}
      >
        <span id={helpId} className="vh">
          Left and right arrows move between expiries, Home and End to the nearest and furthest. The
          table below lists every value.
        </span>
        <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} aria-hidden="true">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.l} x2={M.l + pw} y1={y(t)} y2={y(t)} className={styles.grid} />
              <text x={M.l - 8} y={y(t)} className={styles.yLabel}>
                {axisPct(t, step)}
              </text>
            </g>
          ))}
          {points.map((p, i) =>
            i % every === 0 || i === points.length - 1 ? (
              <text
                key={p.row.expiry.boundary}
                x={x(p.row.expiry.prints)}
                y={h - 14}
                className={styles.xLabel}
              >
                {`${Math.round(p.row.expiry.prints / 24)} d`}
              </text>
            ) : null,
          )}
          <text x={M.l + pw / 2} y={h - 1} className={styles.xTitle}>
            days to expiry
          </text>
          {capPct <= hi ? (
            <line x1={M.l} x2={M.l + pw} y1={y(capPct)} y2={y(capPct)} className={styles.capLine} />
          ) : null}
          {-capPct >= lo ? (
            <line
              x1={M.l}
              x2={M.l + pw}
              y1={y(-capPct)}
              y2={y(-capPct)}
              className={styles.capLine}
            />
          ) : null}
          {lo <= 0 && hi >= 0 ? (
            <line x1={M.l} x2={M.l + pw} y1={y(0)} y2={y(0)} className={styles.zero} />
          ) : null}
          <line
            x1={M.l}
            x2={M.l + pw}
            y1={y(plotPct(anchor))}
            y2={y(plotPct(anchor))}
            className={styles.anchorLine}
          />
          <path d={path((p) => p.row.long.rate)} className={styles.longLine} />
          <path d={path((p) => p.row.short.rate)} className={styles.shortLine} />
          {points.map((p) => {
            const cx = x(p.row.expiry.prints);
            const ly = y(plotPct(p.row.long.rate));
            const sy = y(plotPct(p.row.short.rate));
            const t = p.trailing.wad === null ? null : y(plotPct(BigInt(p.trailing.wad)));
            return (
              <g key={p.row.expiry.boundary}>
                {t !== null ? (
                  <path
                    d={`M${cx} ${t - k}l${k} ${k}l${-k} ${k}l${-k} ${-k}z`}
                    className={styles.trailMark}
                  />
                ) : null}
                <circle cx={cx} cy={ly} r={k - 1} className={styles.longMark} />
                <rect
                  x={cx - (k - 1.3)}
                  y={sy - (k - 1.3)}
                  width={2 * (k - 1.3)}
                  height={2 * (k - 1.3)}
                  className={styles.shortMark}
                />
              </g>
            );
          })}
          {hp ? (
            <line
              x1={x(hp.row.expiry.prints)}
              x2={x(hp.row.expiry.prints)}
              y1={M.t}
              y2={M.t + ph}
              className={styles.cross}
            />
          ) : null}
        </svg>
      </div>

      <figcaption className={styles.caption}>
        <span>
          <i className={styles.keyLong} aria-hidden="true" /> Long Floating pays fixed
        </span>
        <span>
          <i className={styles.keyShort} aria-hidden="true" /> Short Floating receives fixed
        </span>
        <span>
          <i className={styles.keyAnchor} aria-hidden="true" /> anchor
        </span>
        <span>
          <i className={styles.keyTrail} aria-hidden="true" /> Phoenix mean over the same hours
          behind
        </span>
      </figcaption>
    </figure>
  );
}
