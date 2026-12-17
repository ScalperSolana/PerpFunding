"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Rate } from "@/components/trading/Figures";
import { PageHeader } from "@/components/ui/PageHeader";
import { usePairs } from "@/lib/client/pairs";
import { useNow } from "@/lib/client/useNow";
import type { CgLeg, LegVenue, PairsBody } from "@/lib/spread/cg";
import { pairKey, pairOf, phoenixGap } from "@/lib/spread/pairs";
import { hhmm } from "@/lib/time";
import { compactUsd, signedPercent, usdPrice } from "@/lib/venues/view";
import { PhoenixLeg } from "./PhoenixLeg";
import { AssetPicker, Snapshot, SpreadSignLabel, annual, intervalLabel, kindLabel } from "./parts";
import styles from "./Spread.module.css";

/**
 * Spread (06 §6.5 "Spread and arbitrage"; Q145 (h)): two venues' funding for one asset and the
 * signed spread A − B, every rate from CoinGecko's `/derivatives`. Read-only, except "Lock the
 * Phoenix leg", which uses PerpFunding's own quote.
 */
export function Spread({
  initial,
  initialAsset,
  initialA,
  initialB,
}: {
  initial: PairsBody | null;
  initialAsset: string;
  initialA: LegVenue;
  initialB: LegVenue;
}) {
  const id = useId();
  const [asset, setAsset] = useState(initialAsset);
  const [va, setA] = useState<LegVenue>(initialA);
  const [vb, setB] = useState<LegVenue>(initialB);
  const { data, error } = usePairs(initial);
  const now = useNow() ?? data?.generatedAt ?? 0;
  const legs = data?.assets.find((x) => x.symbol === asset)?.legs ?? [];
  const a = legs.find((l) => l.venue === va) ?? null;
  const b = legs.find((l) => l.venue === vb) ?? null;
  const pair = a && b && a.venue !== b.venue ? pairOf(a, b) : null;
  const gap = pair ? phoenixGap(pair) : null;

  const pick = (which: "a" | "b") => (e: { target: { value: string } }) => {
    const v = e.target.value as LegVenue;
    if (which === "a") setA(v);
    else setB(v);
    const url = new URL(window.location.href);
    url.searchParams.set(which, v);
    window.history.replaceState(null, "", url);
  };

  return (
    <>
      <PageHeader
        compact
        title="Spread"
        lead="Two venues' funding on one asset, and the gap between them, per hour."
      />
      <div className={styles.pickRow}>
        <AssetPicker asset={asset} onPick={setAsset} data={data} />
        {data ? <Snapshot data={data} now={now} /> : null}
      </div>

      <div className={styles.pickRow}>
        <VenueSelect label="Venue A" value={va} legs={legs} onChange={pick("a")} />
        <span className={styles.dim} aria-hidden="true">
          minus
        </span>
        <VenueSelect label="Venue B" value={vb} legs={legs} onChange={pick("b")} />
      </div>

      {data === null ? (
        <p className={styles.dim} role="status">
          {error ? `The venues could not be read (${error}).` : "Reading the venues…"}
        </p>
      ) : legs.length === 0 ? (
        <p className={styles.dim}>No venue rate for {asset} in the current snapshot.</p>
      ) : (
        <>
          <div className={styles.hero}>
            <section className={styles.heroMain} aria-labelledby={`${id}-s`}>
              <span id={`${id}-s`} className={styles.heroLabel}>
                {asset} · {a?.name ?? va} minus {b?.name ?? vb}, per hour
              </span>
              {pair ? (
                <>
                  <span className={styles.heroRate} data-testid="spread-rate">
                    <Rate wad={pair.spread} dp={6} />
                    <span className={styles.unit}>/ h</span>
                  </span>
                  <span className={styles.heroSub}>
                    <span className="num">{annual(pair.spread)}</span> simple annual equivalent (×
                    8,760), not a forecast
                  </span>
                  <div className={styles.badges}>
                    {pair.mixedKinds ? (
                      <span className={styles.badge} data-tone="warn">
                        <i aria-hidden="true" />
                        Mixes an hour in progress with a settled hour
                      </span>
                    ) : null}
                    {pair.intervalsDiffer ? (
                      <span className={styles.badge} data-tone="wait">
                        <i aria-hidden="true" />
                        Pays every {intervalLabel(pair.a.interval.minutes)} vs every{" "}
                        {intervalLabel(pair.b.interval.minutes)}
                      </span>
                    ) : null}
                    {!pair.comparable ? (
                      <span className={styles.badge} data-tone="warn">
                        <i aria-hidden="true" />
                        An interval is assumed: not comparable
                      </span>
                    ) : null}
                    {data.coingecko.stale ? (
                      <span className={styles.badge} data-tone="warn">
                        <i aria-hidden="true" />
                        Stale snapshot
                      </span>
                    ) : null}
                  </div>
                  {pair.short && pair.long ? (
                    <div className={styles.direction}>
                      <span>
                        {pair.short.name} is higher:{" "}
                        <strong>
                          short {pair.short.name}, long {pair.long.name}
                        </strong>{" "}
                        receives the gap while it lasts.
                      </span>
                      <Link
                        className={styles.cta}
                        href={`/app/arbitrage?market=${asset}&pair=${pairKey(pair.a.venue, pair.b.venue)}`}
                      >
                        Plan it
                      </Link>
                    </div>
                  ) : (
                    <div className={styles.direction}>
                      The spread is exactly zero: no direction.
                    </div>
                  )}
                </>
              ) : (
                <span className={styles.heroSub}>
                  {a && b
                    ? "Pick two different venues."
                    : "One venue has no rate in this snapshot."}
                </span>
              )}
            </section>
            <LegCard leg={a} label="A" fallback={va} />
            <LegCard leg={b} label="B" fallback={vb} />
          </div>

          {gap && gap.d !== 0n ? (
            <section className={styles.panel} aria-labelledby={`${id}-lock`}>
              <h2 id={`${id}-lock`} className={styles.panelTitle}>
                Lock the Phoenix leg with PerpFunding
              </h2>
              <PhoenixLeg
                asset={asset}
                d={gap.d}
                notional={10_000_000_000n}
                other={{
                  name: gap.other.name,
                  rateWad: BigInt(gap.other.perHourWad),
                  kind: `CoinGecko, ${kindLabel(gap.other)}`,
                }}
              />
              <p className={styles.dim}>
                Shown for 10,000 USDC; set your own size on{" "}
                <Link
                  className={styles.link}
                  href={`/app/arbitrage?market=${asset}&pair=${pairKey(va, vb)}`}
                >
                  Arbitrage
                </Link>
                .
              </p>
            </section>
          ) : null}

          <section className={styles.panel} aria-labelledby={`${id}-what`}>
            <h2 id={`${id}-what`} className={styles.panelTitle}>
              How to read this
            </h2>
            <ul className={styles.list}>
              <li>
                <strong>Every rate here is CoinGecko&rsquo;s figure</strong>, converted to percent
                per hour with the venue&rsquo;s own funding interval. Phoenix&rsquo;s figure here is
                its hour in progress, not the applied print the Markets page shows.
              </li>
              <li>
                <strong>Settled or in progress.</strong> Hyperliquid&rsquo;s figure is its last
                settled hour; the others are the interval in progress and can move before it ends. A
                spread that mixes the two compares different hours.
              </li>
              <li>
                <strong>No history.</strong> CoinGecko keeps no funding history, so this page shows
                the current snapshot only.
              </li>
              <li>
                <strong>The simple annual figure</strong> is the hourly spread × 8,760: not
                compounded and not a forecast.
              </li>
            </ul>
            <SpreadSignLabel />
          </section>
        </>
      )}
    </>
  );
}

function VenueSelect({
  label,
  value,
  legs,
  onChange,
}: {
  label: string;
  value: LegVenue;
  legs: readonly CgLeg[];
  onChange: (e: { target: { value: string } }) => void;
}) {
  return (
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      <select className={styles.select} value={value} onChange={onChange}>
        {legs.some((l) => l.venue === value) ? null : (
          <option value={value}>{value} (no rate)</option>
        )}
        {legs.map((l) => (
          <option key={l.venue} value={l.venue}>
            {l.name} · {l.ticker}
          </option>
        ))}
      </select>
    </label>
  );
}

function LegCard({ leg, label, fallback }: { leg: CgLeg | null; label: string; fallback: string }) {
  if (!leg) {
    return (
      <section className={styles.leg} aria-label={`Venue ${label}`}>
        <span className={styles.legName}>{fallback}</span>
        <span className={styles.dim}>Not quoted in this CoinGecko snapshot.</span>
      </section>
    );
  }
  const wad = BigInt(leg.perHourWad);
  return (
    <section className={styles.leg} aria-label={`Venue ${label}: ${leg.name}`}>
      <div className={styles.legHead}>
        <span className={styles.legName}>
          {leg.name} <span className={styles.dim}>· {label}</span>
        </span>
        <span className={styles.badge} data-tone={leg.rateKind === "settled" ? "ok" : "wait"}>
          <i aria-hidden="true" />
          {kindLabel(leg)}
        </span>
      </div>
      <span className={styles.legRate}>
        <Rate wad={wad} dp={6} />
        <span className={styles.unit}>/ h</span>
      </span>
      <dl className={styles.rows}>
        <div>
          <dt>Simple annual</dt>
          <dd className="num">{annual(wad)}</dd>
        </div>
        <div>
          <dt>CoinGecko&rsquo;s figure</dt>
          <dd className="num">
            {leg.nativePct} % / {intervalLabel(leg.interval.minutes)}
          </dd>
        </div>
        <div>
          <dt>Interval</dt>
          <dd>{leg.interval.note}</dd>
        </div>
        <div>
          <dt>Open interest{leg.oiSides === "half_native" ? " (half the venue's own)" : ""}</dt>
          <dd className="num">{leg.oiUsd !== null ? compactUsd(leg.oiUsd) : "–"}</dd>
        </div>
        <div>
          <dt>24 h volume</dt>
          <dd className="num">{leg.volumeUsd !== null ? compactUsd(leg.volumeUsd) : "–"}</dd>
        </div>
        <div>
          <dt>Basis, (index − last) / last</dt>
          <dd className="num">{leg.basisPct !== null ? signedPercent(leg.basisPct, 4) : "–"}</dd>
        </div>
        <div>
          <dt>Last price</dt>
          <dd className="num">{leg.price ? usdPrice(leg.price) : "–"}</dd>
        </div>
        <div>
          <dt>Snapshot</dt>
          <dd className="num">
            {hhmm(leg.asOf)} UTC · {leg.ticker}
          </dd>
        </div>
      </dl>
    </section>
  );
}
