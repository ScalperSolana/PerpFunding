"use client";

import { usdc } from "@funding/feed-client";
import { useId, useMemo, useState, type ReactNode } from "react";
import { Amount, Rate } from "@/components/trading/Figures";
import { PageHeader } from "@/components/ui/PageHeader";
import { phoenixTradeHref } from "@/lib/carry/view";
import { usePairs } from "@/lib/client/pairs";
import { useNow } from "@/lib/client/useNow";
import type { LegVenue, PairsBody } from "@/lib/spread/cg";
import { pairKey, phoenixGap, screen, type Pair } from "@/lib/spread/pairs";
import { FEE_DEFAULTS, defaultPlanText, parsePlan, plan, type PlanText } from "@/lib/spread/plan";
import { compactUsd } from "@/lib/venues/view";
import { PhoenixLeg } from "./PhoenixLeg";
import { AssetPicker, Snapshot, SpreadSignLabel, annual, intervalLabel, kindLabel } from "./parts";
import styles from "./Spread.module.css";

/** Each venue's own site; Phoenix links its market page (checked 2026-12-13), the others their home page (per-market links not checked). */
const VENUE_SITE: Record<LegVenue, string> = {
  phoenix: "https://www.phoenix.trade/",
  binance: "https://www.binance.com/",
  bybit: "https://www.bybit.com/",
  okx: "https://www.okx.com/",
  hyperliquid: "https://app.hyperliquid.xyz/trade",
  pacifica: "https://www.pacifica.fi/",
  backpack: "https://backpack.exchange/",
};

/**
 * Arbitrage (06 §6.5 "Spread and arbitrage"; Q145 (h)): every venue pair of one asset from
 * CoinGecko's snapshot, ranked by |spread|, and the planner for the pair picked. Signs nothing,
 * except through "Lock the Phoenix leg", which opens the Trade ticket.
 */
export function Arbitrage({
  initial,
  initialAsset,
  initialPair,
}: {
  initial: PairsBody | null;
  initialAsset: string;
  initialPair: [LegVenue, LegVenue] | null;
}) {
  const id = useId();
  const [asset, setAsset] = useState(initialAsset);
  const [picked, setPicked] = useState<string | null>(
    initialPair ? pairKey(initialPair[0], initialPair[1]) : null,
  );
  const { data, error } = usePairs(initial);
  const now = useNow() ?? data?.generatedAt ?? 0;
  const legs = useMemo(
    () => data?.assets.find((x) => x.symbol === asset)?.legs ?? [],
    [data, asset],
  );
  const pairs = useMemo(() => screen(legs), [legs]);
  const keyOf = (p: Pair) => pairKey(p.a.venue, p.b.venue);
  const sel =
    pairs.find((p) => keyOf(p) === picked) ??
    pairs.find((p) => keyOf(p) === `${picked?.split("-")[1]}-${picked?.split("-")[0]}`) ??
    pairs[0] ??
    null;

  const choose = (p: Pair) => {
    setPicked(keyOf(p));
    const url = new URL(window.location.href);
    url.searchParams.set("pair", keyOf(p));
    window.history.replaceState(null, "", url);
  };

  return (
    <>
      <PageHeader
        compact
        title="Arbitrage"
        lead="Every venue pair, ranked by the funding gap: short the higher rate, long the lower."
      />
      <div className={styles.pickRow}>
        <AssetPicker
          asset={asset}
          onPick={(a) => {
            setAsset(a);
            setPicked(null);
          }}
          data={data}
        />
        {data ? <Snapshot data={data} now={now} /> : null}
      </div>

      <section className={styles.panel} aria-labelledby={`${id}-scr`}>
        <div className={styles.panelHead}>
          <h2 id={`${id}-scr`} className={styles.panelTitle}>
            {asset}: venue pairs by funding gap
          </h2>
          <span className={styles.dim}>
            CoinGecko&rsquo;s current rates, per hour. Pick a pair to plan it.
          </span>
        </div>
        {data === null ? (
          <p className={styles.dim} role="status">
            {error ? `The venues could not be read (${error}).` : "Reading the venues…"}
          </p>
        ) : pairs.length === 0 ? (
          <p className={styles.dim}>Fewer than two comparable venue rates for {asset} now.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Short (higher)</th>
                  <th scope="col">Long (lower)</th>
                  <th scope="col">Gap / h</th>
                  <th scope="col">Simple annual</th>
                  <th scope="col">Rates</th>
                  <th scope="col">OI short · long</th>
                  <th scope="col">
                    <span className="sr-only">Plan</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pairs.map((p, i) => {
                  const hi = p.short ?? p.a;
                  const lo = p.long ?? p.b;
                  const gap = p.spread < 0n ? -p.spread : p.spread;
                  const on = sel !== null && keyOf(p) === keyOf(sel);
                  return (
                    <tr key={keyOf(p)} data-selected={on ? "" : undefined}>
                      <td className="num">{i + 1}</td>
                      <td>
                        <b>{hi.name}</b>{" "}
                        <span className={styles.dim}>
                          {kindLabel(hi) === "last settled hour" ? "settled" : "in progress"} ·{" "}
                          {intervalLabel(hi.interval.minutes)}
                        </span>
                      </td>
                      <td>
                        <b>{lo.name}</b>{" "}
                        <span className={styles.dim}>
                          {kindLabel(lo) === "last settled hour" ? "settled" : "in progress"} ·{" "}
                          {intervalLabel(lo.interval.minutes)}
                        </span>
                      </td>
                      <td>
                        <Rate wad={gap} dp={5} />
                      </td>
                      <td className="num">{annual(gap)}</td>
                      <td>
                        {p.mixedKinds ? (
                          <span
                            className={styles.flag}
                            title="One leg is an hour in progress, the other a settled hour"
                          >
                            mixed
                          </span>
                        ) : (
                          <span className={styles.dim}>same kind</span>
                        )}
                      </td>
                      <td className="num">
                        {hi.oiUsd ? compactUsd(hi.oiUsd) : "–"} ·{" "}
                        {lo.oiUsd ? compactUsd(lo.oiUsd) : "–"}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={styles.rowBtn}
                          aria-pressed={on}
                          onClick={() => choose(p)}
                        >
                          {on ? "Planning" : "Plan"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <SpreadSignLabel />
      </section>

      {sel ? <PairPlanner key={`${asset}-${keyOf(sel)}`} asset={asset} pair={sel} /> : null}
    </>
  );
}

function PairPlanner({ asset, pair }: { asset: string; pair: Pair }) {
  const id = useId();
  const [text, setText] = useState<PlanText>(() => defaultPlanText(pair.a.venue, pair.b.venue));
  const parsed = useMemo(() => parsePlan(text), [text]);
  const result = parsed.ok ? plan(pair.spread, parsed.value) : null;
  const set = (k: keyof PlanText) => (e: { target: { value: string } }) =>
    setText((t) => ({ ...t, [k]: e.target.value }));
  const err = (k: keyof PlanText) => (parsed.ok ? undefined : parsed.errors[k]);
  const hi = pair.short;
  const lo = pair.long;
  const gap = phoenixGap(pair);
  const N = parsed.ok ? `${usdc(parsed.value.notional, 0)} USDC` : "the notional";
  const fee = (v: LegVenue) => FEE_DEFAULTS[v];

  return (
    <>
      <div className={styles.layout}>
        <section className={styles.panel} aria-labelledby={`${id}-in`}>
          <h2 id={`${id}-in`} className={styles.panelTitle}>
            Plan: {pair.a.name} and {pair.b.name}
          </h2>
          <Field
            label="Notional, each leg"
            unit="USDC"
            value={text.notional}
            onChange={set("notional")}
            error={err("notional")}
          >
            The same size on both perps.
          </Field>
          <Field
            label="Holding period"
            unit="hours"
            value={text.hours}
            onChange={set("hours")}
            error={err("hours")}
          >
            168 hours is 7 days.
          </Field>
          <div className={styles.fieldPair}>
            <Field
              label={`${pair.a.name} taker fee`}
              unit="bps"
              value={text.feeA}
              onChange={set("feeA")}
              error={err("feeA")}
            >
              <FeeSource v={pair.a.venue} />
            </Field>
            <Field
              label={`${pair.b.name} taker fee`}
              unit="bps"
              value={text.feeB}
              onChange={set("feeB")}
              error={err("feeB")}
            >
              <FeeSource v={pair.b.venue} />
            </Field>
          </div>
          <Field
            label="Slippage haircut, per fill"
            unit="bps"
            value={text.slippage}
            onChange={set("slippage")}
            error={err("slippage")}
          >
            An assumption: four fills, entry and exit on both venues.
          </Field>
          <div className={styles.fieldPair}>
            <Field
              label={`${pair.a.name} leverage`}
              unit="×"
              value={text.levA}
              onChange={set("levA")}
              error={err("levA")}
            >
              Margin = notional / leverage.
            </Field>
            <Field
              label={`${pair.b.name} leverage`}
              unit="×"
              value={text.levB}
              onChange={set("levB")}
              error={err("levB")}
            >
              An assumption.
            </Field>
          </div>
          <p className={styles.help}>
            {fee(pair.a.venue).url && fee(pair.b.venue).url
              ? "Fees are each venue's published base-tier taker fee, read 13 Dec 2026."
              : "A fee marked “assumed” was not checked against that venue: enter yours."}{" "}
            Your tier, referral or staking discount may differ.
          </p>
        </section>

        <section className={styles.panel} aria-labelledby={`${id}-out`} aria-live="polite">
          <h2 id={`${id}-out`} className={styles.panelTitle}>
            What the gap pays now, indicatively
          </h2>
          <div className={styles.result}>
            <span className={styles.dim}>
              {pair.a.name} − {pair.b.name}, per hour, CoinGecko snapshot
            </span>
            <span className={styles.legRate}>
              <Rate wad={pair.spread} dp={6} />
              <span className={styles.unit}>/ h</span>{" "}
              <span className={styles.dim}>
                {annual(pair.spread)} simple annual equivalent, not a forecast
              </span>
            </span>
            {hi && lo ? (
              <span className={styles.warn}>
                <strong>
                  Short {hi.name}, long {lo.name}
                </strong>
                : the short receives the higher rate, the long pays the lower.
              </span>
            ) : (
              <span className={styles.warn}>The gap is exactly zero: no strategy.</span>
            )}
            {pair.mixedKinds ? (
              <span className={styles.warn}>
                One rate is an hour in progress and the other a settled hour: the gap compares
                different hours and the in-progress one can still move.
              </span>
            ) : null}
          </div>
          {result && parsed.ok ? (
            <dl className={styles.rows}>
              <div>
                <dt>Floating carry per hour at this gap (N × |gap|)</dt>
                <dd>
                  <Amount atoms={result.grossPerHour} dp={4} />
                </dd>
              </div>
              <div>
                <dt>Over {parsed.value.hours.toString()} hours, if the gap stayed where it is</dt>
                <dd>
                  <Amount atoms={result.gross} />
                </dd>
              </div>
              <div>
                <dt>Perp fees, entry and exit on both venues</dt>
                <dd className="num">−{usdc(result.net.perpFees)} USDC</dd>
              </div>
              <div>
                <dt>Slippage haircut, four fills</dt>
                <dd className="num">−{usdc(result.net.slippage)} USDC</dd>
              </div>
              <div className={styles.total}>
                <dt>Net, indicative</dt>
                <dd>
                  <Amount atoms={result.net.net} />
                </dd>
              </div>
              <div>
                <dt>Capital: perp margins on both venues</dt>
                <dd className="num">{usdc(result.net.capital)} USDC</dd>
              </div>
              <div>
                <dt>Hours of carry that pay the costs</dt>
                <dd className="num">
                  {result.breakEven === null
                    ? "never at a zero gap"
                    : `${result.breakEven.toString()} h`}
                </dd>
              </div>
            </dl>
          ) : null}
          {result && result.net.net <= 0n && result.breakEven !== null ? (
            <p className={styles.warn}>
              At this gap the costs exceed the carry over this period: not an arbitrage after costs.
              It would need about {result.breakEven.toString()} hours at an unchanged gap, or a
              wider gap.
            </p>
          ) : null}
          <p className={styles.dim}>
            Indicative: CoinGecko&rsquo;s current rates, which change every funding interval and can
            change sign. On the two perps alone nothing is locked.
          </p>
        </section>
      </div>

      <section className={styles.panel} aria-labelledby={`${id}-seq`}>
        <h2 id={`${id}-seq`} className={styles.panelTitle}>
          The legs, step by step
        </h2>
        <p className={styles.note}>
          PerpFunding never opens or closes a perp for you and holds no venue key: you execute the
          perps on each venue yourself.
        </p>
        <ol className={styles.steps}>
          <Step n={1} title="Preflight">
            Check the rates on both venues&rsquo; own pages (CoinGecko&rsquo;s snapshot is a few
            minutes old), the price on both, your collateral on each and the order books for your
            size.
          </Step>
          {gap ? (
            <Step n={2} title="Lock the Phoenix leg with PerpFunding">
              {gap.d !== 0n ? (
                <PhoenixLeg
                  asset={asset}
                  d={gap.d}
                  notional={parsed.ok ? parsed.value.notional : null}
                  other={{
                    name: gap.other.name,
                    rateWad: BigInt(gap.other.perHourWad),
                    kind: `CoinGecko, ${kindLabel(gap.other)}`,
                  }}
                />
              ) : (
                "The gap is zero: no side to lock."
              )}
            </Step>
          ) : null}
          <Step n={gap ? 3 : 2} title="Lock both sides" off>
            <strong>
              Spread market (locks both sides): designed, not live yet (PF-SPREAD-001 S2–S3).
            </strong>{" "}
            A spread swap would fix the whole gap at one quoted rate. There is no spread quote
            today.
          </Step>
          <Step
            n={gap ? 4 : 3}
            title={
              hi && lo ? `Open the perps: short ${hi.name}, long ${lo.name}` : "Open the perps"
            }
          >
            Open {N} on each venue, equal USD size, as close together as you can. Record each fill.
            <span className={styles.stepLinks}>
              {[pair.a, pair.b].map((l) => (
                <a
                  key={l.venue}
                  className={styles.link}
                  href={l.venue === "phoenix" ? phoenixTradeHref(asset) : VENUE_SITE[l.venue]}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open {l.name}
                  {hi && lo ? ` (${l.venue === hi.venue ? "short" : "long"} ${l.ticker})` : ""}
                </a>
              ))}
            </span>
          </Step>
          <Step n={gap ? 5 : 4} title="Reconcile">
            Compare the two fills: size, price and side. A size mismatch is unhedged price exposure.
          </Step>
          <Step n={gap ? 6 : 5} title="Monitor">
            Each venue settles funding on its own interval. Watch the gap, each venue&rsquo;s margin
            and liquidation price: the legs are margined separately.
          </Step>
          <Step n={gap ? 7 : 6} title="Exit">
            Close both perps with the same care: closing one first leaves the other exposed to
            price.
            {gap ? " Close the Phoenix-leg swap on Positions, or hold it to its expiry." : ""}
          </Step>
        </ol>
      </section>

      <section className={styles.panel} aria-labelledby={`${id}-risk`}>
        <h2 id={`${id}-risk`} className={styles.panelTitle}>
          Legging risk, in plain words
        </h2>
        <ul className={styles.list}>
          <li>
            <strong>Nothing makes the legs happen together.</strong> The venues are separate
            systems. If one perp fills and the other does not, or at another size, you hold a
            one-sided position: full price exposure and only one venue&rsquo;s funding.
          </li>
          <li>
            <strong>Order of the legs.</strong> Locking a rate first protects it but leaves a naked
            rate position if a perp then fails; opening the perps first leaves price exposure if the
            lock fails. No order removes the risk: keep the window short.
          </li>
          <li>
            <strong>The gap moves</strong> with each venue&rsquo;s funding and can turn sign; then
            the pair pays.
          </li>
          <li>
            <strong>Each perp can be liquidated on its own venue</strong>, even while the other leg
            gains.
          </li>
        </ul>
      </section>
    </>
  );
}

function FeeSource({ v }: { v: LegVenue }) {
  const f = FEE_DEFAULTS[v];
  return f.url ? (
    <a className={styles.link} href={f.url} target="_blank" rel="noopener noreferrer">
      {f.bps} bps, published
    </a>
  ) : (
    <>{f.bps} bps assumed, not checked</>
  );
}

function Field({
  label,
  unit,
  value,
  onChange,
  error,
  children,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  error: string | undefined;
  children?: ReactNode;
}) {
  return (
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      <span className={styles.inputWrap}>
        <input
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={onChange}
          aria-invalid={error !== undefined}
        />
        <span className={styles.unit}>{unit}</span>
      </span>
      {error ? (
        <span className={styles.error}>{error}</span>
      ) : (
        <span className={styles.help}>{children}</span>
      )}
    </label>
  );
}

function Step({
  n,
  title,
  off,
  children,
}: {
  n: number;
  title: string;
  off?: boolean;
  children: ReactNode;
}) {
  return (
    <li className={styles.step} data-off={off ? "" : undefined}>
      <span className={styles.stepNo}>{n}</span>
      <div className={styles.stepBody}>
        <span className={styles.stepTitle}>{title}</span>
        <div className={styles.stepText}>{children}</div>
      </div>
    </li>
  );
}
