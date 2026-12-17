"use client";

import { pct, signedPct, simpleAnnual } from "@funding/feed-client";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { RateFigure } from "@/components/ui/RateFigure";
import { duration, stamp } from "@/lib/time";
import { axisPct, niceTicks, plotPct, timeTicks, useWidth } from "./scale";
import styles from "./Charts.module.css";

const M = { l: 64, r: 8, t: 10, b: 26 };

/** One hourly print: Phoenix's (raw) or the program's applied (effective) rate. */
export interface ChartPrint {
  boundary: number;
  wad: bigint;
  /** Settlement time, when known: a late settlement is noted in the readout. */
  ts?: number;
  late?: boolean;
}

/** A horizontal reference: the ticket's fixed rate (solid, accent) or the anchor (dashed). */
export interface ChartLine {
  key: string;
  wad: bigint;
  label: string;
  kind: "fixed" | "ref";
}

/**
 * Hourly prints as bars diverging from zero, oldest left: blue above, rose below (design
 * system §7). A time axis, a rate axis, and a crosshair with a readout on hover and with the
 * arrow keys: the hour, the print with its simple annual figure, and "capped" when it was.
 *
 * `capMode`: Phoenix's raw prints ("raw") are flagged when beyond the protocol cap, with the
 * rate they would apply at; the program's applied prints ("applied", the `Market` ring of
 * effective rates, 04 §4.4) are flagged "capped" when they sit at the cap. "Include the cap"
 * widens the scale to the cap; "Show as table" lists every print.
 */
export function PrintChart({
  prints,
  from,
  to,
  cap,
  label,
  series = "Phoenix print",
  capMode = "raw",
  lines = [],
  capToggle = true,
  height,
  toolbar,
}: {
  /** Prints inside [from, to], oldest first. */
  prints: readonly ChartPrint[];
  /** First and last boundary of the range shown. */
  from: number;
  to: number;
  /**
   * The protocol cap, drawn and flagged. Omitted for a series it does not bound (the spread
   * markets: PF-SPREAD-001 §8.3 says the Phoenix-only cap is not the spread's).
   */
  cap?: bigint;
  /** What the chart shows, for screen readers and the table caption. */
  label: string;
  /** The legend's name for a bar. */
  series?: string;
  capMode?: "raw" | "applied";
  lines?: readonly ChartLine[];
  capToggle?: boolean;
  height?: { desktop: number; phone: number };
  /** Extra controls before the toggles (a range picker). */
  toolbar?: ReactNode;
}) {
  const [wrapRef, width] = useWidth<HTMLDivElement>(760);
  const [hover, setHover] = useState<number | null>(null);
  const [kbd, setKbd] = useState(false);
  const [withCap, setWithCap] = useState(false);
  const [table, setTable] = useState(false);
  const tableId = useId();
  const helpId = useId();

  if (prints.length === 0) {
    return <p className={styles.empty}>No prints in this range.</p>;
  }

  const phone = width < 520;
  const h = phone ? (height?.phone ?? 200) : (height?.desktop ?? 260);
  const pw = Math.max(40, width - M.l - M.r);
  const ph = h - M.t - M.b;
  const hasCap = cap !== undefined;
  const capWad = cap ?? 0n;
  const capPct = plotPct(capWad);
  const vals = prints.map((p) => plotPct(p.wad));
  const lineVals = lines.map((l) => plotPct(l.wad));
  let lo = Math.min(0, ...vals, ...lineVals);
  let hi = Math.max(0, ...vals, ...lineVals);
  if (withCap && hasCap) {
    lo = Math.min(lo, -capPct);
    hi = Math.max(hi, capPct);
  }
  const pad = (hi - lo) * 0.08 || 0.0005;
  hi += pad;
  if (lo < 0) lo -= pad;
  const { ticks, step } = niceTicks(lo, hi, phone ? 4 : 5);
  lo = Math.min(lo, ticks[0] ?? lo);
  hi = Math.max(hi, ticks.at(-1) ?? hi);

  const slots = Math.max(1, Math.round((to - from) / 3600) + 1);
  const slot = pw / slots;
  const gap = slot >= 4 ? Math.min(2, slot * 0.25) : 0;
  const bw = Math.min(24, slot - gap);
  const cx = (b: number) => M.l + ((b - from) / 3600 + 0.5) * slot;
  const y = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * ph;
  const y0 = y(0);
  const xt = timeTicks(from, to, Math.max(3, Math.floor(pw / (phone ? 64 : 88))));

  const isCapped = (p: ChartPrint) =>
    hasCap &&
    (capMode === "raw" ? p.wad > capWad || p.wad < -capWad : p.wad >= capWad || p.wad <= -capWad);
  const capTopIn = hasCap && capPct <= hi;
  const capBotIn = hasCap && -capPct >= lo;

  const nearest = (clientX: number, rect: DOMRect) => {
    const f = Math.min(1, Math.max(0, (clientX - rect.left - M.l) / pw));
    const target = from + f * (to - from + 3600) - 1800;
    let best = 0;
    prints.forEach((p, i) => {
      if (Math.abs(p.boundary - target) < Math.abs(prints[best]!.boundary - target)) best = i;
    });
    return best;
  };

  const onKey = (e: KeyboardEvent) => {
    const last = prints.length - 1;
    const cur = hover ?? last;
    const move: Record<string, number> = {
      ArrowLeft: cur - 1,
      ArrowRight: cur + 1,
      PageUp: cur - 24,
      PageDown: cur + 24,
      Home: 0,
      End: last,
    };
    const next = move[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setKbd(true);
    setHover(Math.min(last, Math.max(0, next)));
  };

  // The readout shows the hovered print, else the latest, so the line never jumps.
  const hp = prints[hover ?? prints.length - 1]!;
  const summary = `${prints.length} hourly prints from ${stamp(prints[0]!.boundary)} to ${stamp(
    prints.at(-1)!.boundary,
  )}`;

  return (
    <figure className={styles.figure}>
      <div className={styles.toolbar}>
        <div
          className={styles.readout}
          data-idle={hover === null ? "" : undefined}
          aria-live={kbd ? "polite" : "off"}
          aria-atomic="true"
        >
          <span className={styles.readoutTime}>
            {hover === null ? "Latest, " : ""}
            {stamp(hp.boundary)}
          </span>
          <RateFigure wad={hp.wad} className={styles.readoutRate} />
          <span className={styles.readoutDim}>
            per hour, <span className="num">{signedPct(simpleAnnual(hp.wad), 2)}%</span> simple
            annual
          </span>
          {isCapped(hp) ? (
            <span className={styles.flag}>
              {capMode === "raw"
                ? `capped: applies as ${signedPct(hp.wad > 0n ? capWad : -capWad, 2)}%`
                : "capped"}
            </span>
          ) : null}
          {hp.late && hp.ts !== undefined ? (
            <span className={styles.flag}>settled {duration(hp.ts - hp.boundary)} late</span>
          ) : null}
        </div>
        <div className={styles.toggles}>
          {toolbar}
          {capToggle && hasCap ? (
            <button
              type="button"
              className={styles.toggle}
              aria-pressed={withCap}
              onClick={() => setWithCap((v) => !v)}
            >
              Include the cap
            </button>
          ) : null}
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={table}
            aria-controls={tableId}
            onClick={() => setTable((v) => !v)}
          >
            {table ? "Hide table" : "Show as table"}
          </button>
        </div>
      </div>

      <div
        ref={wrapRef}
        className={styles.plot}
        tabIndex={0}
        role="group"
        aria-roledescription="chart"
        aria-label={`${label}. ${summary}.`}
        aria-describedby={helpId}
        onKeyDown={onKey}
        onFocus={() => setHover((v) => v ?? prints.length - 1)}
        onBlur={() => {
          setHover(null);
          setKbd(false);
        }}
        onPointerMove={(e) => {
          setKbd(false);
          setHover(nearest(e.clientX, e.currentTarget.getBoundingClientRect()));
        }}
        onPointerLeave={() => setHover(null)}
      >
        <span id={helpId} className="sr-only">
          Left and right arrows move one hour, Page Up and Page Down one day, Home and End to the
          first and last print. The table view lists every print.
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
          {xt.map(({ t, label: l }) => (
            <g key={t}>
              <line x1={cx(t)} x2={cx(t)} y1={M.t + ph} y2={M.t + ph + 4} className={styles.tick} />
              <text x={cx(t)} y={h - 6} className={styles.xLabel}>
                {l}
              </text>
            </g>
          ))}

          {capTopIn ? (
            <>
              <line
                x1={M.l}
                x2={M.l + pw}
                y1={y(capPct)}
                y2={y(capPct)}
                className={styles.capLine}
              />
              <text x={M.l + pw - 4} y={y(capPct) - 5} className={styles.capLabel}>
                cap +{pct(capWad, 2)}%/h
              </text>
            </>
          ) : null}
          {capBotIn ? (
            <>
              <line
                x1={M.l}
                x2={M.l + pw}
                y1={y(-capPct)}
                y2={y(-capPct)}
                className={styles.capLine}
              />
              <text x={M.l + pw - 4} y={y(-capPct) + 13} className={styles.capLabel}>
                cap −{pct(capWad, 2)}%/h
              </text>
            </>
          ) : null}

          {hover !== null ? (
            <rect
              x={cx(hp.boundary) - slot / 2}
              width={slot}
              y={M.t}
              height={ph}
              className={styles.hoverBand}
            />
          ) : null}

          {prints.map((p, i) => {
            const yp = y(vals[i]!);
            const sign = p.wad > 0n ? "up" : p.wad < 0n ? "down" : "zero";
            const w = Math.max(0.8, bw);
            return (
              <path
                key={p.boundary}
                d={barPath(
                  cx(p.boundary) - w / 2,
                  Math.min(yp, y0),
                  w,
                  Math.max(1, Math.abs(yp - y0)),
                  bw >= 6 ? 2 : 0,
                  sign === "down",
                )}
                className={styles.bar}
                data-sign={sign}
                data-dim={hover !== null && hover !== i ? "" : undefined}
              />
            );
          })}

          <line x1={M.l} x2={M.l + pw} y1={y0} y2={y0} className={styles.zero} />

          {lines.map((l, i) => (
            <line
              key={l.key}
              x1={M.l}
              x2={M.l + pw}
              y1={y(lineVals[i]!)}
              y2={y(lineVals[i]!)}
              className={l.kind === "fixed" ? styles.fixedLine : styles.refLine}
            />
          ))}

          {hover !== null ? (
            <line
              x1={cx(hp.boundary)}
              x2={cx(hp.boundary)}
              y1={M.t}
              y2={M.t + ph}
              className={styles.cross}
            />
          ) : null}
        </svg>
      </div>

      <figcaption className={styles.caption}>
        <span>
          <i className={styles.keyBars} aria-hidden="true" /> {series}, per hour
        </span>
        {lines.map((l) => (
          <span key={l.key}>
            <i
              className={l.kind === "fixed" ? styles.keyFixed : styles.keyRef}
              aria-hidden="true"
            />{" "}
            {l.label} <RateFigure wad={l.wad} />
            <span>
              per hour (<span className="num">{signedPct(simpleAnnual(l.wad), 2)}%</span> simple
              annual)
            </span>
          </span>
        ))}
        {hasCap ? (
          <span>
            Cap ±{pct(capWad, 2)}%/h{capTopIn || capBotIn ? "" : ", outside this scale"}
          </span>
        ) : null}
      </figcaption>

      {table ? (
        <div id={tableId} className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className="sr-only">{`${label}, newest first`}</caption>
            <thead>
              <tr>
                <th scope="col">Hour (UTC)</th>
                <th scope="col">Print, per hour</th>
                <th scope="col">Simple annual</th>
                <th scope="col">Note</th>
              </tr>
            </thead>
            <tbody>
              {[...prints].reverse().map((p) => (
                <tr key={p.boundary}>
                  <th scope="row">{stamp(p.boundary)}</th>
                  <td>
                    <RateFigure wad={p.wad} />
                  </td>
                  <td className="num">{signedPct(simpleAnnual(p.wad), 2)}%</td>
                  <td>
                    {isCapped(p) ? (capMode === "raw" ? "beyond the cap " : "capped ") : ""}
                    {p.late && p.ts !== undefined
                      ? `settled ${duration(p.ts - p.boundary)} late`
                      : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div id={tableId} hidden />
      )}
    </figure>
  );
}

/** A bar from the zero line, its data end rounded by `r` and square at the baseline. */
function barPath(x: number, top: number, w: number, h: number, r: number, down: boolean): string {
  const rr = Math.min(r, w / 2, h);
  if (rr <= 0) return `M${x} ${top}h${w}v${h}h${-w}Z`;
  if (!down) {
    return `M${x} ${top + h}V${top + rr}q0 ${-rr} ${rr} ${-rr}h${w - 2 * rr}q${rr} 0 ${rr} ${rr}V${top + h}Z`;
  }
  return `M${x} ${top}h${w}V${top + h - rr}q0 ${rr} ${-rr} ${rr}h${-(w - 2 * rr)}q${-rr} 0 ${-rr} ${-rr}Z`;
}
