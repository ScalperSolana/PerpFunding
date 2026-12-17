"use client";

import { signedPct, usdc, type PrintJson } from "@funding/feed-client";
import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react";
import { CountUp } from "@/components/motion/CountUp";
import { MARKETS } from "@/config/markets";
import { useFunding } from "@/lib/client/funding";
import { useSeen } from "@/lib/client/motion";
import styles from "./Home.module.css";

const WAD = 10n ** 18n;
const ATOMS = 1_000_000n;
const SIZES = [1_000n, 5_000n, 10_000n] as const;
type Side = "long" | "short";

/**
 * The landing page's worked example, on Phoenix's real prints of the last 7 days: the funding a
 * perp paid each hour (bars), and what it pays with a matching swap at a fixed rate (flip the
 * switch: every bar settles onto the fixed rate). The fixed rate is the same prints' mean, so it
 * is an illustration, not a quote, and has no annual figure (01 §1.5, 06 §6.5, Q58). Amounts are
 * bigint atoms; floats are plot coordinates and the count-up's in-between frames only.
 */
export function HedgeExplorer() {
  const { snapshot } = useFunding();
  const [symbol, setSymbol] = useState("SOL");
  const [side, setSide] = useState<Side>("long");
  const [size, setSize] = useState<bigint>(10_000n);
  const [hedged, setHedged] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const seen = useSeen(box, 0.3);

  const m = snapshot.markets.find((x) => x.symbol === symbol);
  const recent = m?.ok ? m.recent : null;
  const model = useMemo(() => build(recent ?? [], side, size * ATOMS), [recent, side, size]);

  return (
    <div className={styles.explorer} ref={box}>
      <div className={styles.controls}>
        <Segmented
          label="Market"
          value={symbol}
          options={MARKETS.filter((c) => c.mvp).map((c) => [c.symbol, c.symbol])}
          onChange={setSymbol}
        />
        <Segmented
          label="Your Phoenix perp"
          value={side}
          options={[
            ["long", "Long"],
            ["short", "Short"],
          ]}
          onChange={(v) => setSide(v as Side)}
        />
        <Segmented
          label="Size, USDC"
          value={String(size)}
          options={SIZES.map((s) => [String(s), usdc(s * ATOMS, 0)])}
          onChange={(v) => setSize(BigInt(v))}
        />
        <button
          type="button"
          role="switch"
          aria-checked={hedged}
          className={styles.switch}
          onClick={() => setHedged((h) => !h)}
        >
          <span className={styles.switchTrack} aria-hidden="true">
            <i />
          </span>
          {hedged ? "With the swap" : "Perp alone"}
        </button>
      </div>

      {model === null ? (
        <p className={styles.unavailable}>Phoenix&apos;s prints could not be read just now.</p>
      ) : (
        <>
          <div className={styles.stats}>
            <Stat
              label="Funding over 7 days"
              atoms={hedged ? model.totalHedged : model.total}
              run={seen}
            />
            <Stat label="Cheapest hour" atoms={hedged ? model.fixedHour : model.low} run={seen} />
            <Stat label="Dearest hour" atoms={hedged ? model.fixedHour : model.high} run={seen} />
            <div className={styles.stat}>
              <span>Fixed rate, illustrative</span>
              <b className="num">{signedPct(model.fixed, 6)}% / h</b>
            </div>
          </div>

          <figure
            className={styles.bars}
            data-on={seen ? "" : undefined}
            data-hedged={hedged ? "" : undefined}
          >
            <div className={styles.barsPlot} aria-hidden="true">
              <i className={styles.barsFixed} />
              {model.bars.map((b, k) => (
                <span
                  key={k}
                  className={b.up ? styles.barPay : styles.barGet}
                  style={
                    {
                      "--i": k,
                      "--top": `${hedged ? 50 : b.top}%`,
                      "--h": `${hedged ? 0 : b.h}%`,
                    } as CSSProperties
                  }
                />
              ))}
            </div>
            <figcaption className={styles.barsCap}>
              <span>
                {hedged
                  ? `With the swap, every one of the last ${model.n} hours costs the fixed rate: no swings left.`
                  : `Each bar is one of the last ${model.n} hours: what a ${usdc(size * ATOMS, 0)} USDC ${symbol} perp ${side} paid in funding, above the line when it paid more than the fixed rate, below when less.`}
              </span>
              <span className={styles.keyFixed}>Fixed rate</span>
            </figcaption>
          </figure>
        </>
      )}
      <p className={styles.fine}>
        On Phoenix&apos;s last 7 days of {symbol} prints (Phoenix, external), before fees. The swap
        is {side === "long" ? "Long" : "Short"} Floating, the same size. The fixed rate is set to
        those prints&apos; mean, so the totals match: a fixed rate removes the swings, not the
        level. A real fixed rate is quoted by the pool and differs. Assumes the perp&apos;s notional
        stays the same and every print stays inside the ±0.04% cap. Positive: Phoenix longs pay
        shorts.
      </p>
    </div>
  );
}

function Stat({ label, atoms, run }: { label: string; atoms: bigint; run: boolean }) {
  const exact = payText(atoms);
  const target = Number(atoms) / 1e6;
  const format = useCallback(
    (n: number) => (n === target ? exact : payText(BigInt(Math.round(n * 1e6)))),
    [target, exact],
  );
  return (
    <div className={styles.stat}>
      <span>{label}</span>
      <CountUp value={target} format={format} run={run} ms={700} />
    </div>
  );
}

/** "pay 12.30 USDC" or "receive 4.10 USDC": the sign as a word, not colour. */
function payText(atoms: bigint): string {
  return atoms < 0n ? `receive ${usdc(-atoms)} USDC` : `pay ${usdc(atoms)} USDC`;
}

function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (v: string) => void;
}) {
  return (
    <div className={styles.seg} role="radiogroup" aria-label={label}>
      <span className={styles.segLabel}>{label}</span>
      <div className={styles.segRow}>
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={v === value}
            className={styles.segBtn}
            onClick={() => onChange(v)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

interface Bar {
  top: number;
  h: number;
  up: boolean;
}

function build(prints: readonly PrintJson[], side: Side, notional: bigint) {
  if (prints.length < 24) return null;
  const sgn = side === "long" ? 1n : -1n;
  // Positive print: longs pay. A cost is positive when the perp pays.
  const cost = prints.map((p) => (sgn * notional * BigInt(p.wad)) / WAD);
  const sumWad = prints.reduce((a, p) => a + BigInt(p.wad), 0n);
  const fixed = sumWad / BigInt(prints.length);
  const fixedHour = (sgn * notional * fixed) / WAD;
  const total = cost.reduce((a, b) => a + b, 0n);
  const low = cost.reduce((a, b) => (b < a ? b : a));
  const high = cost.reduce((a, b) => (b > a ? b : a));

  // Plot: each hour's cost against the fixed rate, around a centre line. With the swap every
  // hour costs the fixed rate, so every bar shrinks onto the line.
  const dev = cost.map((c) => Number(c - fixedHour));
  // The 97th percentile sets the scale, so one outlier hour does not flatten the rest; a bar
  // beyond it stops at the plot's edge.
  const mags = dev.map(Math.abs).sort((a, b) => a - b);
  const most = (mags[Math.floor(mags.length * 0.97)] ?? 0) * 1.15 || 1;
  const bar = (d: number): Bar => {
    const h = Math.min(Math.abs(d) / most, 1) * 47;
    return { top: d >= 0 ? 50 - h : 50, h, up: d >= 0 };
  };
  return {
    n: prints.length,
    fixed,
    fixedHour,
    total,
    totalHedged: fixedHour * BigInt(prints.length),
    low,
    high,
    bars: dev.map(bar),
  };
}
