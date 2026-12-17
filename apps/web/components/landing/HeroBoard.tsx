"use client";

import { signedPct, simpleAnnual, type MarketFunding, type PrintJson } from "@funding/feed-client";
import Link from "next/link";
import { useId, type CSSProperties } from "react";
import { useFlash } from "@/components/motion/useFlash";
import { RateFigure } from "@/components/ui/RateFigure";
import { MARKETS } from "@/config/markets";
import { useFunding } from "@/lib/client/funding";
import { useNow } from "@/lib/client/useNow";
import styles from "./Home.module.css";

/** Prints in each row's sparkline: the last two days. */
const SPARK = 48;

/**
 * The hero's live board: Phoenix's hourly funding for each market the app shows, refreshed every
 * 30 seconds (FundingProvider), with the time to the next hourly print. Rates per hour with the
 * simple annual figure, the sign label and the source (06 §6.5). A print that changes flashes in
 * the direction it moved.
 */
export function HeroBoard() {
  const { snapshot, refreshError, retrying } = useFunding();
  return (
    <div className={styles.board}>
      <div className={styles.boardHead}>
        <p className={styles.boardTitle}>Phoenix funding</p>
        <span className={refreshError ? styles.boardStale : styles.boardLive}>
          <i className="live-dot" aria-hidden="true" />
          {refreshError ? "Retrying" : "Live"}
        </span>
        <span className={styles.chip}>Phoenix, external</span>
      </div>
      <NextPrint />
      <ul className={styles.boardRows}>
        {MARKETS.map((c, i) => (
          <Row
            key={c.symbol}
            symbol={c.symbol}
            name={c.mvp ? c.name : `${c.name} · data only`}
            m={snapshot.markets.find((x) => x.symbol === c.symbol)}
            loading={retrying}
            i={i}
          />
        ))}
      </ul>
      <div className={styles.boardFoot}>
        <span>Per hour, with the simple annual (× 8,760). Positive: Phoenix longs pay shorts.</span>
        <Link href="/app">
          Open the app <span aria-hidden="true">→</span>
        </Link>
      </div>
    </div>
  );
}

/** Time to the next hourly print and how far the hour has run, ticking once a second. */
function NextPrint() {
  const now = useNow();
  const into = now === null ? null : now % 3600;
  const left = into === null ? null : 3600 - into;
  const mm = left === null ? "--" : String(Math.floor(left / 60)).padStart(2, "0");
  const ss = left === null ? "--" : String(left % 60).padStart(2, "0");
  return (
    <div className={styles.next}>
      <div className={styles.nextText}>
        <span>Next hourly print in</span>
        <b className="num" aria-live="off">
          {mm}:{ss}
        </b>
      </div>
      <div className={styles.nextBar} aria-hidden="true">
        <i style={{ transform: `scaleX(${into === null ? 0 : into / 3600})` }} />
      </div>
    </div>
  );
}

function Row({
  symbol,
  name,
  m,
  loading,
  i,
}: {
  symbol: string;
  name: string;
  m: MarketFunding | undefined;
  /** The first read is still being retried: a missing market is loading, not unavailable. */
  loading: boolean;
  i: number;
}) {
  // Flash only when the shown print changes, never on the first value.
  const rate = useFlash(m?.ok ? BigInt(m.last.wad) : null);

  return (
    <li className={styles.boardRow} style={{ "--i": i } as CSSProperties}>
      <span className={styles.sym}>
        <b>{symbol}</b>
        <span>{name}</span>
      </span>
      {m?.ok ? (
        <>
          <Spark prints={m.recent.slice(-SPARK)} />
          <span className={styles.rate}>
            <span ref={rate}>
              <RateFigure wad={BigInt(m.last.wad)} />
            </span>
            <span className="num">{signedPct(simpleAnnual(BigInt(m.last.wad)), 2)}% annual</span>
          </span>
        </>
      ) : loading ? (
        <>
          <span className={`${styles.spark} ${styles.sparkSkel}`} aria-hidden="true" />
          <span className={styles.rate} aria-label="Loading">
            <span className="skeleton" style={{ width: "9ch" }} />
            <span className="skeleton" style={{ width: "11ch" }} />
          </span>
        </>
      ) : (
        <span className={styles.unavailable}>Unavailable just now</span>
      )}
    </li>
  );
}

/** A two-day sparkline of the prints around zero, drawn in on first paint. */
function Spark({ prints }: { prints: readonly PrintJson[] }) {
  const fade = `spark${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  if (prints.length < 2) return <span className={styles.spark} />;
  const W = 96;
  const H = 30;
  const v = prints.map((p) => Number(BigInt(p.wad)) / 1e18);
  // The prints' own range, so each market's swings show; the zero line only when it is in it.
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const span = hi - lo || 1;
  const x = (k: number) => (k / (v.length - 1)) * W;
  const y = (n: number) => 2 + (1 - (n - lo) / span) * (H - 4);
  const d = v.map((n, k) => `${k ? "L" : "M"}${x(k).toFixed(1)},${y(n).toFixed(1)}`).join("");
  const lastUp = (v[v.length - 1] ?? 0) >= 0;
  return (
    <svg className={styles.spark} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {lo < 0 && hi > 0 ? (
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} className={styles.sparkZero} />
      ) : null}
      <defs>
        <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d}L${W},${H}L0,${H}Z`} fill={`url(#${fade})`} className={styles.sparkArea} />
      <path d={d} pathLength={1} className={styles.sparkLine} />
      <circle
        cx={x(v.length - 1)}
        cy={y(v[v.length - 1] ?? 0)}
        r="2.4"
        className={lastUp ? styles.sparkUp : styles.sparkDown}
      />
    </svg>
  );
}
