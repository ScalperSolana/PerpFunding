"use client";

import {
  boundaryAt,
  indicativeCurve,
  meanOver,
  pct,
  printsInWindow,
  signedPct,
  simpleAnnual,
  warmupAnchor,
  type MarketHistory,
} from "@funding/feed-client";
import { DEFAULTS } from "@funding/quant/params";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CurveChart, type CurvePoint } from "@/components/charts/CurveChart";
import { PrintChart } from "@/components/charts/PrintChart";
import {
  MarketPicker,
  RANGES,
  RangeTabs,
  setQuery,
  type RangeKey,
} from "@/components/markets/controls";
import { PrivateModelNotice } from "@/components/ui/PrivateModelNotice";
import { RateFigure } from "@/components/ui/RateFigure";
import { PageHeader } from "@/components/ui/PageHeader";
import { SignLabel } from "@/components/ui/SignLabel";
import { useHistory } from "@/lib/client/history";
import { useNow } from "@/lib/client/useNow";
import { orPrivate } from "@/lib/privateModel";
import { dayMonth, hhmm, stamp } from "@/lib/time";
import ms from "@/components/markets/Markets.module.css";
import { Annual } from "@/components/markets/Annual";
import { CURVE_MARKETS, USDC, parseUsdc, usdcText } from "./notional";

/** "1,000" or "1,000.5": the notional actually used, with grouping. */
const usdc = (atoms: bigint) => usdcText(atoms, true);
import styles from "./Curve.module.css";

const P = DEFAULTS;
const PRESETS = [100n, 1_000n, 10_000n];

export function Curve({
  initialSymbol,
  initialNotional,
  initialHistory,
}: {
  initialSymbol: string;
  initialNotional: string;
  initialHistory: MarketHistory | null;
}) {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [text, setText] = useState(initialNotional);
  const [range, setRange] = useState<RangeKey>("30d");
  const market = CURVE_MARKETS.find((m) => m.symbol === symbol) ?? CURVE_MARKETS[0]!;
  const { prints, history, error } = useHistory(market.symbol, initialHistory);
  const now = useNow();

  const parsed = parseUsdc(text);
  const valid = parsed !== null && parsed >= P.minNotional && parsed <= P.maxNotional;
  const [lastGood, setLastGood] = useState<bigint>(
    parsed !== null && valid ? parsed : 1_000n * USDC,
  );
  const notional = valid ? parsed : lastGood;

  // Public edition: the pricing model is private, so `seed` is null once the prints are in.
  const seed = useMemo(() => (prints ? orPrivate(() => warmupAnchor(prints, P)) : null), [prints]);
  const modelPrivate = prints !== null && seed === null;
  const lastBoundary = now === null ? null : boundaryAt(now);
  const lastPrint = prints?.at(-1)?.boundary ?? null;

  const points = useMemo<CurvePoint[] | null>(() => {
    if (!seed?.ok || lastBoundary === null || prints === null || lastPrint === null) return null;
    return orPrivate(() =>
      indicativeCurve(seed.anchor, lastBoundary, notional, P).map((row) => ({
        row,
        trailing: meanOver(prints, lastPrint, row.expiry.prints),
      })),
    );
  }, [seed, lastBoundary, notional, prints, lastPrint]);

  const hours = RANGES.find((r) => r.key === range)!.hours;
  const trailing = useMemo(
    () => (prints && lastPrint !== null ? printsInWindow(prints, lastPrint, hours) : []),
    [prints, lastPrint, hours],
  );

  const pick = (s: string) => {
    setSymbol(s);
    setQuery({ market: s });
  };
  const setNotional = (t: string) => {
    setText(t);
    const v = parseUsdc(t);
    if (v !== null && v >= P.minNotional && v <= P.maxNotional) {
      setLastGood(v);
      setQuery({ notional: usdcText(v, false) });
    }
  };

  return (
    <>
      <PageHeader
        compact
        title="Curve"
        lead="The fixed hourly rate a pool would quote for every valid expiry, Long Floating and Short Floating, at the size you choose."
      />

      {modelPrivate ? (
        <PrivateModelNotice path={`/app/curve?market=${market.symbol}`} />
      ) : (
        <div className={styles.indicative} role="note">
          <strong>
            Indicative: what a new pool would quote now from Phoenix&apos;s real prints. No pool
            exists yet.
          </strong>
          <span>
            Computed in your browser with the protocol&apos;s own pricing model (03 §3.5) at the
            beta parameters, with an empty pool. Nothing can be traded at these rates. A real quote
            also moves with the pool&apos;s positions, and an open needs a live market, a funded
            pool and a permit.
          </span>
        </div>
      )}

      <div className={styles.controls}>
        <MarketPicker
          markets={CURVE_MARKETS}
          value={market.symbol}
          onChange={pick}
          label="Market"
        />
        <div className={styles.size}>
          <label htmlFor="notional" className={styles.sizeLabel}>
            Notional, USDC ({usdc(P.minNotional)} to {usdc(P.maxNotional)})
          </label>
          <div className={styles.sizeRow}>
            <input
              id="notional"
              className={`num ${styles.input}`}
              inputMode="decimal"
              autoComplete="off"
              value={text}
              aria-invalid={!valid}
              aria-describedby={valid ? undefined : "notional-err"}
              onChange={(e) => setNotional(e.target.value)}
            />
            <div className={ms.segmented} role="group" aria-label="Preset sizes">
              {PRESETS.map((n) => (
                <button
                  key={n.toString()}
                  type="button"
                  aria-pressed={valid && parsed === n * USDC}
                  onClick={() => setNotional(n.toString())}
                >
                  {n.toLocaleString("en-US")}
                </button>
              ))}
            </div>
          </div>
          {!valid ? (
            <p id="notional-err" className={styles.err} role="alert">
              Enter {usdc(P.minNotional)} to {usdc(P.maxNotional)} USDC. Showing {usdc(notional)}{" "}
              USDC.
            </p>
          ) : null}
        </div>
      </div>
      <p className={ms.note}>
        HYPE is Phoenix data only, with no planned market (open question Q50), so it has no curve.
      </p>

      {prints === null ? (
        <p className={ms.error} role="status">
          {history && !history.ok
            ? `Phoenix history for ${market.symbol} could not be read (${history.error}).`
            : error
              ? `Phoenix history for ${market.symbol} could not be read (${error}).`
              : "Loading Phoenix history…"}
        </p>
      ) : modelPrivate ? null : seed && !seed.ok ? (
        <p className={ms.error} role="status">
          No indicative curve for {market.symbol}:{" "}
          {seed.reason === "incomplete"
            ? `the anchor needs the last ${seed.need} hourly prints and ${seed.need - seed.have} are missing from Phoenix's history${seed.at.length ? ` (first: ${stamp(seed.at[0]!)})` : ""}. Missing hours are not filled.`
            : `a print in the last ${seed.need} hours is above the protocol's hard ceiling of ±0.1%/h, which the program never applies (04 §4.3 S9).`}
        </p>
      ) : seed?.ok ? (
        <>
          <section className={ms.panel} aria-labelledby="inputs-title">
            <h2 id="inputs-title" className={ms.panelTitle}>
              Inputs
            </h2>
            <dl className={styles.inputs}>
              <div className={styles.anchor}>
                <dt>Anchor, per hour</dt>
                <dd>
                  <RateFigure wad={seed.anchor} className={ms.mid} />
                  <span className={ms.dim}>
                    <span className="num">{signedPct(simpleAnnual(seed.anchor), 2)}%</span> simple
                    annual
                  </span>
                  <span className={ms.dim}>
                    Mean of Phoenix&apos;s {seed.prints} prints (Phoenix, external) from{" "}
                    {stamp(seed.first)} to {stamp(seed.last)}, each clamped to ±{pct(P.cap, 2)}%/h
                    {seed.capped ? ` (${seed.capped} were)` : ""}: the anchor a market has when its
                    {` ${seed.prints}`}-print warm-up ends (04 §4.6).
                  </span>
                </dd>
              </div>
              <div>
                <dt>Half-spread</dt>
                <dd>
                  <span className="num">±{pct(P.halfSpread, 6)}%/h</span>
                  <span className={ms.dim}>
                    ±<Annual wad={P.halfSpread} magnitude />
                  </span>
                  <span className={ms.dim}>
                    beta default; Long pays above, Short receives below
                  </span>
                </dd>
              </div>
              <div>
                <dt>Slope</dt>
                <dd>
                  <span className="num">{pct(P.slope, 6)}%/h</span>
                  <Annual wad={P.slope} className={ms.dim} magnitude />
                  <span className={ms.dim}>
                    at full skew; size reference {usdc(P.refNotional)} USDC ×{" "}
                    {P.refPrints.toString()} prints
                  </span>
                </dd>
              </div>
              <div>
                <dt>Inventory skew</dt>
                <dd>
                  <span className="num">0</span>
                  <span className={ms.dim}>a new pool has no positions</span>
                </dd>
              </div>
              <div>
                <dt>Cap</dt>
                <dd>
                  <span className="num">±{pct(P.cap, 2)}%/h</span>
                  <span className={ms.dim}>a quote beyond it cannot open</span>
                </dd>
              </div>
              <div>
                <dt>Remaining capacity</dt>
                <dd>
                  <span className={ms.after}>after launch</span>
                  <span className={ms.dim}>no pool exists</span>
                </dd>
              </div>
            </dl>
          </section>

          <section className={ms.panel} aria-labelledby="ts-title">
            <div className={ms.panelHead}>
              <h2 id="ts-title" className={ms.panelTitle}>
                {market.symbol} fixed rate by expiry, at {usdc(notional)} USDC
              </h2>
              <span className={ms.source}>Indicative</span>
            </div>
            <SignLabel />
            {points === null || lastBoundary === null ? (
              <p className={ms.dim}>Reading the clock…</p>
            ) : (
              <>
                {lastPrint !== null && lastPrint < lastBoundary ? (
                  <p className={ms.dim} role="status">
                    Phoenix&apos;s {hhmm(lastBoundary)} UTC print is not in yet; the anchor uses
                    prints to {hhmm(lastPrint)} UTC. A live market would not open until it is
                    applied.
                  </p>
                ) : null}
                <CurveChart
                  points={points}
                  anchor={seed.anchor}
                  cap={P.cap}
                  label={`${market.symbol} indicative fixed rate per hour by days to expiry, Long and Short, at ${usdc(notional)} USDC`}
                />
                <QuoteTable points={points} symbol={market.symbol} lastBoundary={lastBoundary} />
              </>
            )}
          </section>
        </>
      ) : null}

      {prints !== null && lastPrint !== null ? (
        <section className={ms.panel} aria-labelledby="trail-title">
          <div className={ms.panelHead}>
            <div className={styles.titleWithSource}>
              <h2 id="trail-title" className={ms.panelTitle}>
                Trailing Phoenix prints
              </h2>
              <span
                className={ms.source}
                title="Read from Phoenix's public API. Not a rate applied by PerpFunding."
              >
                Phoenix, external
              </span>
            </div>
            <RangeTabs value={range} onChange={setRange} />
          </div>
          <PrintChart
            prints={trailing}
            from={lastPrint - (hours - 1) * 3600}
            to={lastPrint}
            cap={P.cap}
            label={`${market.symbol} Phoenix funding per hour, last ${RANGES.find((r) => r.key === range)!.label}`}
          />
        </section>
      ) : null}

      <p className={ms.footnote}>
        Rates are percent of notional per hour; the simple annual figure is the hourly rate × 8,760,
        not compounded. Long Floating receives each print and pays the fixed rate; Short Floating
        pays each print and receives it. Every quote rounds against the trader. The hour in progress
        is never estimated. A position offsets perp funding only approximately and does not hedge
        price.
      </p>
    </>
  );
}

function QuoteTable({
  points,
  symbol,
  lastBoundary,
}: {
  points: readonly CurvePoint[];
  symbol: string;
  lastBoundary: number;
}) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className="vh">
          {`${symbol} indicative quotes per expiry, from the last boundary ${stamp(lastBoundary)}`}
        </caption>
        <thead>
          <tr>
            <th scope="col">Expiry (00:00 UTC)</th>
            <th scope="col">Long Floating pays fixed</th>
            <th scope="col">Short Floating receives fixed</th>
            <th scope="col">Phoenix mean, same hours behind</th>
            <th scope="col">
              <span className="vh">Trade</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {points.map(({ row, trailing }) => (
            <tr key={row.expiry.boundary}>
              <th scope="row">
                <span className={styles.date}>{dayMonth(row.expiry.boundary)}</span>
                <span className={styles.sub}>
                  {row.expiry.prints} prints · {Math.round(row.expiry.prints / 24)} d
                </span>
              </th>
              <QuoteCell label="Long pays" q={row.long} />
              <QuoteCell label="Short receives" q={row.short} />
              <td data-label="Phoenix mean behind">
                {trailing.wad === null ? (
                  <span className={styles.sub}>no prints</span>
                ) : (
                  <>
                    <RateFigure wad={BigInt(trailing.wad)} />
                    <Annual wad={BigInt(trailing.wad)} className={styles.sub} />
                    <span className={styles.sub}>
                      {trailing.count === trailing.hours
                        ? `${trailing.count} prints`
                        : `${trailing.count} of ${trailing.hours} hours`}
                    </span>
                  </>
                )}
              </td>
              <td className={styles.go}>
                <Link
                  href={`/app/trade?market=${symbol}&expiry=${row.expiry.boundary}`}
                  aria-label={`Trade ${symbol}, expiry ${dayMonth(row.expiry.boundary)}`}
                >
                  Trade →
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function QuoteCell({ label, q }: { label: string; q: CurvePoint["row"]["long"] }) {
  return (
    <td data-label={label}>
      <RateFigure wad={q.rate} />
      <span className={styles.sub}>
        {q.inBounds ? (
          <>
            <span className="num">{signedPct(simpleAnnual(q.rate), 2)}%</span> simple annual
          </>
        ) : (
          "beyond the cap: an open would fail"
        )}
      </span>
    </td>
  );
}
