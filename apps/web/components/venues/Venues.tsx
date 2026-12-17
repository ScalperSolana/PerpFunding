"use client";

import {
  pct,
  printsInWindow,
  signedPct,
  type MarketHistory,
  type Print,
} from "@funding/feed-client";
import { DEFAULTS } from "@funding/quant/params";
import { maxOpenNotional, pending, validExpiries, valuation } from "@funding/sdk";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PrintChart } from "@/components/charts/PrintChart";
import { RANGES, RangeTabs, setQuery, type RangeKey } from "@/components/markets/controls";
import { PageHeader } from "@/components/ui/PageHeader";
import { RateFigure } from "@/components/ui/RateFigure";
import { MARKETS } from "@/config/markets";
import { useChain } from "@/lib/client/chain";
import { useHistory } from "@/lib/client/history";
import { useNow } from "@/lib/client/useNow";
import { useVenues } from "@/lib/client/venues";
import { duration, hhmm, stamp } from "@/lib/time";
import type { VenueMarketTable, VenueRow, VenuesSnapshot } from "@/lib/venues/model";
import {
  DIVERGENCE_WAD,
  compactUsd,
  defaultMarket,
  diverges,
  intervalSentence,
  lockState,
  intervalLabel,
  nativeLabel,
  nativePercent,
  signedPercent,
  usdPrice,
  widestGap,
  type LockState,
} from "@/lib/venues/view";
import { Hint } from "./Hint";
import styles from "./Venues.module.css";

const CAP = DEFAULTS.cap;
const THRESHOLD_ANNUAL = pct(DIVERGENCE_WAD * 8760n, 2);
const THRESHOLD_HOURLY = pct(DIVERGENCE_WAD, 3);

type Quoted = Extract<VenueRow, { status: "quoted" }>;

const GAP_HINT = `Gap = Phoenix − venue, per hour. Positive: Phoenix's rate is higher than the venue's. The badge marks a gap wider than ${THRESHOLD_HOURLY}% per hour (about ${THRESHOLD_ANNUAL}% a year, simple): a display threshold, no alert is sent.`;
const BASIS_HINT =
  "CoinGecko's basis: (index − last price) / last price. Positive means the perp trades below its index, the opposite of the usual premium.";

/** A simple annual figure from WAD, signed: "+10.95%". */
const annualText = (wad: string) => `${signedPct(BigInt(wad), 2)}%`;

export function Venues({
  initial,
  initialSymbol,
  initialHistory,
  defaulted,
}: {
  initial: VenuesSnapshot | null;
  initialSymbol: string;
  initialHistory: MarketHistory | null;
  /** The market was picked for its gap, not named in the link. */
  defaulted: boolean;
}) {
  const { data, error } = useVenues(initial);
  const [symbol, setSymbol] = useState(initialSymbol);
  const [picked, setPicked] = useState(!defaulted);
  const [range, setRange] = useState<RangeKey>("7d");
  const now = useNow();
  const cfg = MARKETS.find((m) => m.symbol === symbol) ?? MARKETS[0]!;
  const table = data?.markets.find((m) => m.symbol === symbol) ?? null;

  // The markets open for trading, from the chain read (the server does not read the chain).
  const { snapshot: chain } = useChain();
  const liveKey = chain
    ? chain.markets
        .filter((m) => m.market?.status === "Live")
        .map((m) => m.symbol)
        .join(",")
    : null;
  const live = useMemo(() => (liveKey ? new Set(liveKey.split(",")) : undefined), [liveKey]);

  // A first render without the venues (the server's first CoinGecko read took longer than the
  // page waits): once they arrive, open on the widest gap, unless a market was chosen meanwhile.
  // Once the chain says which markets are live, prefer the widest gap among those.
  // Only then: a later venues refresh never moves the market under the reader.
  const [settled, setSettled] = useState(initial !== null);
  const [appliedLive, setAppliedLive] = useState<string | null>(null);
  useEffect(() => {
    if (data === null) return;
    const first = !settled;
    if (first) setSettled(true);
    if (picked || (!first && liveKey === appliedLive)) return;
    setAppliedLive(liveKey);
    setSymbol(defaultMarket(data.markets, initialSymbol, live));
  }, [settled, data, picked, initialSymbol, live, liveKey, appliedLive]);

  const pick = (s: string) => {
    setSymbol(s);
    setPicked(true);
    setQuery({ market: s });
  };

  const cg = data?.coingecko ?? null;
  const stale = cg?.ok ? cg.staleReason : undefined;
  const clocks = useMemo(() => (data ? intervalSentence(data.markets) : null), [data]);

  return (
    <>
      <PageHeader
        compact
        title="Funding across venues"
        lead="Phoenix's hourly funding next to six other perp venues, every rate on one scale: percent of notional per hour."
      />

      <div className={styles.pickRow}>
        <div className={styles.picker} role="group" aria-label="Market">
          {MARKETS.map((m) => {
            const t = data?.markets.find((x) => x.symbol === m.symbol);
            const g = t ? widestGap(t) : null;
            return (
              <button
                key={m.symbol}
                type="button"
                className={styles.pick}
                aria-pressed={m.symbol === symbol}
                onClick={() => pick(m.symbol)}
              >
                <span className={styles.pickSymbol}>
                  {m.symbol}
                  {g !== null && diverges(g) ? (
                    <i className={styles.pickDot} title="A venue diverges from Phoenix" />
                  ) : null}
                </span>
                <span className={styles.pickSub}>
                  {g === null ? "no gap read" : `widest gap ${pct(g * 8760n, 2)}%/yr`}
                </span>
                {m.mvp ? null : <span className={styles.pickSub}>external history only</span>}
              </button>
            );
          })}
        </div>
        <p className={styles.pickNote}>
          {picked ||
          data === null ||
          table === null ||
          widestGap(table) === null ||
          defaultMarket(data.markets, "", live) !== symbol
            ? null
            : live?.has(symbol)
              ? `Showing ${symbol}: the widest gap between Phoenix and a venue among the markets open for trading.`
              : `Showing ${symbol}: the widest gap between Phoenix and a venue right now.`}
        </p>
      </div>

      {cg && !cg.ok ? (
        <p className={styles.notice} role="status">
          <strong>Venue rates unavailable.</strong>{" "}
          {cg.error === "COINGECKO_API_KEY is not set"
            ? "This server has no CoinGecko API key, so only Phoenix is shown."
            : cg.error === "loading"
              ? "The first read from CoinGecko is still running; this page asks again in a few seconds."
              : `Reason: ${cg.error}. The server tries again every minute.`}
        </p>
      ) : stale ? (
        <p className={styles.notice} role="status">
          <span className={styles.staleBadge}>Stale</span> The latest CoinGecko read failed ({stale}
          ). These are the last good figures, read {cg?.ok ? stamp(cg.fetchedAt) : ""}.
        </p>
      ) : null}
      {error && data ? (
        <p className={styles.notice} role="status">
          This page could not refresh ({error}); the figures are from {stamp(data.generatedAt)}.
        </p>
      ) : null}

      {table === null ? (
        <section className={styles.panel} aria-busy="true">
          <div className={styles.skelRows} aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i}>
                <span className="skeleton" style={{ width: "14ch" }} />
                <span className="skeleton" style={{ width: "10ch" }} />
                <span className="skeleton" style={{ width: "8ch" }} />
                <span className="skeleton" style={{ width: "12ch" }} />
              </div>
            ))}
          </div>
          <p className={styles.dim} role="status">
            {error ? `Could not read the venues (${error}).` : "Reading the venues…"}
          </p>
        </section>
      ) : (
        <>
          <Summary table={table} snapshot={data!} now={now} />
          <VenueTable
            table={table}
            now={now}
            mvp={cfg.mvp}
            cgOk={cg?.ok === true}
            incomplete={cg?.ok ? cg.incomplete : undefined}
          />
        </>
      )}

      <ChartPanel
        symbol={symbol}
        initialHistory={initialHistory}
        table={table}
        range={range}
        onRange={setRange}
      />

      <div className={styles.explain}>
        <section className={styles.explainPanel} aria-labelledby="why-hour">
          <h2 id="why-hour" className={styles.explainTitle}>
            Why per hour
          </h2>
          <p>
            {clocks
              ? `Venues charge funding on different clocks: ${clocks}. `
              : "Venues charge funding on different clocks: Phoenix every hour, others on their own interval, often 8 hours. "}
            Rates are only comparable over the same period, so each venue&apos;s rate is divided by
            its own interval: 0.0100% per 8 h is 0.00125% per hour. The simple annual figure is the
            hourly rate × 8,760, not compounded.
          </p>
        </section>
        <section className={styles.explainPanel} aria-labelledby="settled">
          <h2 id="settled" className={styles.explainTitle}>
            Settled or in progress
          </h2>
          <p>
            <strong>Settled</strong> is the rate of an interval that has ended, as charged
            (Hyperliquid&apos;s last hour). <strong>In progress</strong> is the venue&apos;s running
            figure for the interval not yet over; it can move until the interval ends. Phoenix is
            always its last applied print: PerpFunding never estimates the hour in progress.
          </p>
        </section>
      </div>
    </>
  );
}

/** The header strip: Phoenix's print, the widest gap, CoinGecko spot and snapshot time. */
function Summary({
  table,
  snapshot,
  now,
}: {
  table: VenueMarketTable;
  snapshot: VenuesSnapshot;
  now: number | null;
}) {
  const ph = table.phoenix;
  const cg = snapshot.coingecko;
  const widest = table.venues
    .filter((v): v is Quoted => v.status === "quoted" && v.gapPerHourWad !== null)
    .sort((a, b) => {
      const x = BigInt(a.gapPerHourWad!);
      const y = BigInt(b.gapPerHourWad!);
      const ax = x < 0n ? -x : x;
      const ay = y < 0n ? -y : y;
      return ax === ay ? 0 : ax > ay ? -1 : 1;
    })[0];
  return (
    <dl className={styles.strip}>
      <div className={styles.cellLead}>
        <dt>
          Phoenix, external <span className={styles.dim}>· last applied print</span>
        </dt>
        {ph.ok ? (
          <>
            <dd className={styles.lead}>
              <RateFigure wad={BigInt(ph.perHourWad)} />
              <span className={styles.unit}>/ h</span>
            </dd>
            <dd className={styles.sub}>
              <span className="num">{annualText(ph.annualWad)}</span> simple annual · boundary{" "}
              {stamp(ph.boundary)}
              {ph.staleReason ? " · latest read failed" : ""}
            </dd>
          </>
        ) : (
          <dd className={styles.sub}>Unavailable: Phoenix could not be read ({ph.error}).</dd>
        )}
      </div>
      <div>
        <dt>Widest gap now</dt>
        {widest ? (
          <>
            <dd className={styles.value}>
              {widest.name}{" "}
              <span className={styles.nowrap}>
                <span className="num">{annualText(widest.gapAnnualWad!)}</span>
                <span className={styles.unit}>a&nbsp;year</span>
              </span>
            </dd>
            <dd className={styles.sub}>
              <RateFigure wad={BigInt(widest.gapPerHourWad!)} /> per hour, Phoenix − {widest.name}
            </dd>
          </>
        ) : (
          <dd className={styles.sub}>
            {cg.ok ? "none: no venue rate to compare" : "none: venue rates unavailable"}
          </dd>
        )}
      </div>
      <div>
        <dt>CoinGecko spot</dt>
        {table.spot ? (
          <>
            <dd className={`${styles.value} num`}>{usdPrice(table.spot.usd)}</dd>
            <dd className={styles.sub}>
              {table.spot.change24hPct !== null ? (
                <span className="num">{signedPercent(table.spot.change24hPct, 2)} in 24 h</span>
              ) : null}
            </dd>
          </>
        ) : (
          <dd className={styles.sub}>unavailable</dd>
        )}
      </div>
      <div>
        <dt>CoinGecko snapshot</dt>
        {cg.ok && cg.snapshotAt !== null ? (
          <>
            <dd className={`${styles.value} num`}>
              {hhmm(cg.snapshotAt)} UTC
              {cg.staleReason ? <span className={styles.staleBadge}>Stale</span> : null}
            </dd>
            <dd className={styles.sub}>
              {now !== null ? `${duration(now - cg.snapshotAt)} ago, ` : ""}newest venue row
            </dd>
          </>
        ) : (
          <dd className={styles.sub}>{cg.ok ? "no venue row" : "not read"}</dd>
        )}
      </div>
    </dl>
  );
}

/** The ticket's default expiry: the seventh valid one, or the last (components/trade). */
const TICKET_EXPIRY_INDEX = 6;

function LockAction({ symbol, mvp }: { symbol: string; mvp: boolean }) {
  const { network, snapshot, stale, error, math } = useChain();
  const view = snapshot?.markets.find((m) => m.symbol === symbol);
  const market = view?.market ?? null;
  const data = view?.data ?? null;
  const configData = snapshot?.configData ?? null;
  const now = snapshot?.now ?? null;
  // The pool by the program's own code (wasm), as the ticket computes it. The sizes are
  // computed only for a Live market with nothing pending: while a print is pending the Fresh
  // check fails for every size, and the ticket holds the open itself.
  const pool = useMemo(() => {
    if (math !== "ready" || market === null || data === null || now === null) return null;
    const nav = valuation(data, now).nav;
    if (market.status !== "Live" || configData === null || pending(market, now) > 0) {
      return { nav, maxLong: null, maxShort: null };
    }
    const expiries = validExpiries(market, now);
    const expiry = expiries[Math.min(TICKET_EXPIRY_INDEX, expiries.length - 1)];
    if (expiry === undefined) return { nav, maxLong: 0n, maxShort: 0n };
    const max = (side: 1 | -1) =>
      maxOpenNotional(data, configData, { side, expiryBoundary: expiry }, now);
    return { nav, maxLong: max(1), maxShort: max(-1) };
  }, [math, market, data, configData, now]);
  const state: LockState = lockState(symbol, {
    mvp,
    network: network?.name ?? null,
    chain: snapshot ? { now: snapshot.now, config: snapshot.config, market } : null,
    stale,
    error,
    math,
    pool,
  });
  if (state.kind === "open") {
    return (
      <div className={styles.lock}>
        <Link href={state.href} className={styles.lockBtn}>
          Lock this rate
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Link>
        <span className={styles.lockSub}>Opens the {symbol} ticket; you choose the side</span>
      </div>
    );
  }
  return (
    <div className={styles.lock}>
      <button type="button" className={styles.lockBtn} disabled aria-describedby="lock-why">
        Lock this rate
      </button>
      <span id="lock-why" className={styles.lockSub}>
        {state.kind === "loading" ? (
          "Reading the network…"
        ) : (
          <>
            {state.text}
            {state.sub ? ` · ${state.sub}` : ""}
          </>
        )}
      </span>
    </div>
  );
}

function VenueTable({
  table,
  now,
  mvp,
  cgOk,
  incomplete,
}: {
  table: VenueMarketTable;
  now: number | null;
  mvp: boolean;
  /** CoinGecko has been read: the venue rows say where they come from. */
  cgOk: boolean;
  /** CoinGecko listed more rows than were read. */
  incomplete: string | undefined;
}) {
  const ph = table.phoenix;
  const pm = table.phoenixMarket;
  const quotedRows = table.venues.filter((v): v is Quoted => v.status === "quoted");
  const fromTable = quotedRows.filter((v) => v.interval.origin === "table");
  const unverified = quotedRows.filter((v) => v.interval.origin === "assumed");
  return (
    <section className={styles.panel} aria-labelledby="venues-title">
      <div className={styles.panelHead}>
        <div className={styles.panelHeadText}>
          <h2 id="venues-title" className={styles.panelTitle}>
            {table.symbol} across venues
          </h2>
          <span className={styles.dim}>
            {cgOk ? (
              <>Phoenix from its own API; every other row, OI and basis from CoinGecko</>
            ) : (
              "Phoenix from its own API; the venue rows need CoinGecko"
            )}
          </span>
        </div>
        <LockAction symbol={table.symbol} mvp={mvp} />
      </div>
      <p className={styles.phoneHints}>
        <span>
          Gap = Phoenix − venue <Hint label="About the gap">{GAP_HINT}</Hint>
        </span>
        <span>
          Basis <Hint label="About the basis">{BASIS_HINT}</Hint>
        </span>
      </p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className="sr-only">
            {table.symbol} funding per hour at Phoenix and six other venues, with the gap from
            Phoenix
          </caption>
          <thead>
            <tr>
              <th scope="col" className={styles.text}>
                Venue
              </th>
              <th scope="col">Rate, per hour</th>
              <th scope="col">Simple annual</th>
              <th scope="col" className={styles.text}>
                Native
              </th>
              <th scope="col">
                Gap vs Phoenix <Hint label="About the gap">{GAP_HINT}</Hint>
              </th>
              <th scope="col">OI (CoinGecko, USD)</th>
              <th scope="col">
                Basis <Hint label="About the basis">{BASIS_HINT}</Hint>
              </th>
              <th scope="col">Age</th>
            </tr>
          </thead>
          <tbody>
            <tr className={styles.phoenixRow} data-error={ph.ok ? undefined : ""}>
              <th scope="row" className={`${styles.text} ${styles.cVenue}`}>
                <span className={styles.venueName}>
                  Phoenix <span className={styles.tag}>external</span>
                </span>
                <span className={styles.ticker}>{table.symbol}</span>
              </th>
              {ph.ok ? (
                <>
                  <td className={styles.cRate} data-label="Per hour">
                    <RateFigure wad={BigInt(ph.perHourWad)} />
                  </td>
                  <td className={`num ${styles.cAnnual}`} data-label="Simple annual">
                    {annualText(ph.annualWad)}
                  </td>
                  <td className={`${styles.text} ${styles.cNative}`} data-label="Native">
                    <span className="num">{nativePercent(ph.pct)} % / 1 h</span>
                    <span className={styles.kind}>applied print</span>
                  </td>
                  <td className={styles.cGap} data-label="Gap">
                    <span className={styles.dim}>reference</span>
                  </td>
                </>
              ) : (
                <td colSpan={4} className={`${styles.text} ${styles.cWide}`}>
                  <span className={styles.dim}>Phoenix unavailable: {ph.error}</span>
                </td>
              )}
              <td className={`num ${styles.cOi}`} data-label="OI">
                {pm?.oiUsd ? compactUsd(pm.oiUsd) : <span className={styles.dim}>–</span>}
              </td>
              <td className={`num ${styles.cBasis}`} data-label="Basis">
                {pm?.basisPct ? signedPercent(pm.basisPct) : <span className={styles.dim}>–</span>}
              </td>
              <td className={`num ${styles.cAge}`} data-label="Age">
                {ph.ok ? (
                  <Age
                    now={now}
                    at={ph.boundary}
                    suffix={ph.staleReason ? "since the print · read failed" : "since the print"}
                    oldAfter={PHOENIX_OLD_S}
                    forceOld={ph.staleReason !== undefined}
                  />
                ) : (
                  "–"
                )}
              </td>
            </tr>
            {table.venues.map((v) => (
              <VenueTr key={v.venue} v={v} now={now} />
            ))}
            <tr className={styles.muted}>
              <th scope="row" className={`${styles.text} ${styles.cVenue}`}>
                <span className={styles.venueName}>Drift</span>
                <span className={styles.ticker}>{table.symbol}-PERP</span>
              </th>
              <td colSpan={7} className={`${styles.text} ${styles.cWide}`}>
                <span className={styles.dim}>not covered by CoinGecko</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className={styles.foot}>
        <p className={styles.signs}>
          <span>Rates: positive, longs pay shorts.</span>
          <span>Gap = Phoenix − venue: positive, Phoenix&apos;s rate is the higher.</span>
        </p>
        <ul className={styles.notes}>
          <li>
            <span className={styles.divBadge}>
              <i aria-hidden="true" />
              Diverges
            </span>{" "}
            the gap is wider than {THRESHOLD_HOURLY}% per hour (about {THRESHOLD_ANNUAL}% a year).
          </li>
          <li>
            <sup>1</sup> One side of the book: at Binance and Bybit CoinGecko&apos;s open interest
            equals one side (longs or shorts), not both. <sup>2</sup> At Hyperliquid it is half of
            Hyperliquid&apos;s own open-interest figure. At OKX, Pacifica, Backpack and Phoenix it
            has not been checked.
          </li>
          <li>
            Basis is CoinGecko&apos;s (index − last) / last: positive means the perp trades below
            its index. Age is each row&apos;s own CoinGecko time; CoinGecko refreshes about every 5
            minutes and lags the venues by a few minutes.
          </li>
          {fromTable.length > 0 ? (
            <li>
              <span className={styles.schedBadge}>schedule</span> Interval from published schedule,
              checked {fromTable[0]!.interval.checked ?? "earlier"}:{" "}
              {fromTable.map((v) => `${v.name} ${intervalLabel(v.interval.minutes)}`).join(", ")}.
              The venue&apos;s own API did not answer this server; its rate is compared as usual.
            </li>
          ) : null}
          {unverified.length > 0 ? (
            <li>
              <span className={styles.idleBadge}>unverified</span>{" "}
              {unverified.map((v) => `${v.name}: ${v.interval.note}`).join("; ")}. Not compared with
              Phoenix: no gap and no badge.
            </li>
          ) : null}
          {incomplete ? (
            <li>{incomplete}: a venue shown as not quoted may be on a later page.</li>
          ) : null}
          {mvp ? null : (
            <li>
              {table.symbol} has no PerpFunding market: Phoenix&apos;s figures are its external
              history only.
            </li>
          )}
        </ul>
      </div>
    </section>
  );
}

/** A venue row is old after 30 minutes: CoinGecko refreshes about every 5. */
const VENUE_OLD_S = 30 * 60;
/** Phoenix's print is old once the next one is 10 minutes late: 70 minutes after its boundary. */
const PHOENIX_OLD_S = 70 * 60;

function Age({
  now,
  at,
  suffix,
  oldAfter = VENUE_OLD_S,
  forceOld = false,
}: {
  now: number | null;
  at: number;
  suffix?: string;
  oldAfter?: number;
  /** Styled as old regardless of the time (Phoenix's latest read failed). */
  forceOld?: boolean;
}) {
  const old = forceOld || (now !== null && now - at > oldAfter);
  return (
    <>
      <span data-old={old ? "" : undefined} className={styles.age}>
        {now === null ? `${hhmm(at)} UTC` : duration(now - at)}
      </span>
      <span className={styles.kind}>{suffix ?? `at ${hhmm(at)} UTC`}</span>
    </>
  );
}

function VenueTr({ v, now }: { v: VenueRow; now: number | null }) {
  const name = (
    <th scope="row" className={`${styles.text} ${styles.cVenue}`}>
      <span className={styles.venueName}>
        {v.name}
        {v.status === "quoted" && v.gapPerHourWad !== null && diverges(BigInt(v.gapPerHourWad)) ? (
          <span className={styles.divBadge} title={`Gap wider than ${THRESHOLD_HOURLY}% per hour`}>
            <i aria-hidden="true" />
            Diverges
          </span>
        ) : null}
      </span>
      <span className={styles.ticker}>{v.ticker}</span>
    </th>
  );
  if (v.status !== "quoted") {
    const text =
      v.status === "not_quoted"
        ? "not quoted in the last 24 h"
        : v.status === "invalid"
          ? "CoinGecko's row did not validate"
          : "no CoinGecko data";
    return (
      <tr className={styles.muted}>
        {name}
        <td
          colSpan={7}
          className={`${styles.text} ${styles.cWide}`}
          title={v.status === "invalid" ? v.error : undefined}
        >
          <span className={styles.dim}>{text}</span>
        </td>
      </tr>
    );
  }
  const gap = v.gapPerHourWad === null ? null : BigInt(v.gapPerHourWad);
  return (
    <tr data-diverges={gap !== null && diverges(gap) ? "" : undefined}>
      {name}
      <td className={styles.cRate} data-label="Per hour">
        <RateFigure wad={BigInt(v.perHourWad)} />
      </td>
      <td className={`num ${styles.cAnnual}`} data-label="Simple annual">
        {annualText(v.annualWad)}
      </td>
      <td
        className={`${styles.text} ${styles.cNative}`}
        data-label="Native"
        title={v.interval.note}
      >
        <span className="num">{nativeLabel(v.nativePct, v.interval.minutes)}</span>
        <span className={styles.kind}>
          {v.rateKind === "settled" ? "settled" : "in progress"}
          {v.interval.origin === "table" ? (
            <span
              className={styles.schedBadge}
              title={`Interval from published schedule, checked ${v.interval.checked ?? "earlier"}`}
            >
              schedule
            </span>
          ) : v.interval.origin === "assumed" ? (
            <span className={styles.idleBadge}>unverified</span>
          ) : null}
        </span>
      </td>
      <td className={styles.cGap} data-label="Gap vs Phoenix">
        {gap === null ? (
          <span className={styles.dim}>
            {v.interval.verified ? "no Phoenix print" : "interval unknown"}
          </span>
        ) : (
          <>
            <RateFigure wad={gap} />
            <span className={`${styles.kind} ${styles.nowrap}`}>
              <span className="num">{annualText(v.gapAnnualWad!)}</span>
              {"\u00a0a\u00a0year"}
            </span>
          </>
        )}
      </td>
      <td className={`num ${styles.cOi}`} data-label="OI">
        {v.oiUsd === null ? (
          <span className={styles.dim}>–</span>
        ) : (
          <>
            {compactUsd(v.oiUsd)}
            {v.oiSides === "one" ? (
              <sup title="One side of the book">1</sup>
            ) : v.oiSides === "half_native" ? (
              <sup title="Half of Hyperliquid's own open-interest figure">2</sup>
            ) : null}
          </>
        )}
      </td>
      <td className={`num ${styles.cBasis}`} data-label="Basis">
        {v.basisPct === null ? <span className={styles.dim}>–</span> : signedPercent(v.basisPct)}
      </td>
      <td className={`num ${styles.cAge}`} data-label="Age">
        <Age now={now} at={v.asOf} />
      </td>
    </tr>
  );
}

/**
 * Phoenix's hourly history (the Markets chart) and, beside it, every venue's rate now on one
 * scale. The venues have no history here (CoinGecko keeps none), so they are a strip of bars, not
 * lines across the chart: six dashed lines at nearly one level could not be told apart.
 */
function ChartPanel({
  symbol,
  initialHistory,
  table,
  range,
  onRange,
}: {
  symbol: string;
  initialHistory: MarketHistory | null;
  table: VenueMarketTable | null;
  range: RangeKey;
  onRange: (r: RangeKey) => void;
}) {
  const { prints, history, error } = useHistory(symbol, initialHistory);
  const hours = RANGES.find((r) => r.key === range)!.hours;
  const end = prints?.at(-1)?.boundary ?? null;
  const shown = useMemo<Print[]>(
    () => (prints && end !== null ? printsInWindow(prints, end, hours) : []),
    [prints, end, hours],
  );

  return (
    <section className={styles.panel} aria-labelledby="chart-title">
      <div className={styles.panelHead}>
        <div className={styles.panelHeadText}>
          <h2 id="chart-title" className={styles.panelTitle}>
            {symbol}: Phoenix&apos;s prints and the venues now
          </h2>
          <span className={styles.dim}>
            Phoenix&apos;s hourly prints (Phoenix, external), and beside them the venue rates of the
            current snapshot: CoinGecko has no funding history.
          </span>
        </div>
      </div>
      <div className={styles.chartGrid}>
        <div className={styles.chartArea}>
          {prints === null ? (
            <p className={styles.dim} role="status">
              {history && !history.ok
                ? `History could not be read (${history.error}).`
                : error
                  ? `History could not be read (${error}).`
                  : "Loading history…"}
            </p>
          ) : (
            <PrintChart
              prints={shown}
              from={end! - (hours - 1) * 3600}
              to={end!}
              cap={CAP}
              label={`${symbol} Phoenix funding per hour, last ${RANGES.find((r) => r.key === range)!.label}`}
              capToggle={false}
              toolbar={<RangeTabs value={range} onChange={onRange} />}
            />
          )}
        </div>
        {table ? <NowStrip table={table} /> : null}
      </div>
    </section>
  );
}

/** Every rate now, per hour, as bars from a shared zero: Phoenix first, then the venues. */
function NowStrip({ table }: { table: VenueMarketTable }) {
  const rows: { key: string; name: string; wad: bigint; phoenix?: boolean }[] = [];
  if (table.phoenix.ok) {
    rows.push({
      key: "phoenix",
      name: "Phoenix",
      wad: BigInt(table.phoenix.perHourWad),
      phoenix: true,
    });
  }
  for (const v of table.venues) {
    // An assumed interval would put a guess beside measured rates: left out of the strip.
    if (v.status === "quoted" && v.interval.verified) {
      rows.push({ key: v.venue, name: v.name, wad: BigInt(v.perHourWad) });
    }
  }
  const max = rows.reduce(
    (m, r) => ((r.wad < 0n ? -r.wad : r.wad) > m ? (r.wad < 0n ? -r.wad : r.wad) : m),
    1n,
  );
  const hasNeg = rows.some((r) => r.wad < 0n);
  return (
    <figure className={styles.now}>
      <figcaption className={styles.nowHead}>
        <span className={styles.nowTitle}>Now, per hour</span>
        {rows.some((r) => !r.phoenix) ? (
          <span className={styles.dim}>venue rates: CoinGecko&apos;s current snapshot.</span>
        ) : (
          <span className={styles.dim}>venue rates unavailable</span>
        )}
      </figcaption>
      {rows.length === 0 ? (
        <p className={styles.dim}>No rate read.</p>
      ) : (
        <ul className={styles.nowList} data-neg={hasNeg ? "" : undefined}>
          {rows.map((r) => {
            const share = Number(((r.wad < 0n ? -r.wad : r.wad) * 1000n) / max) / 10;
            return (
              <li key={r.key} data-phoenix={r.phoenix ? "" : undefined}>
                <span className={styles.nowName}>{r.name}</span>
                <span className={styles.nowTrack} aria-hidden="true">
                  <i
                    data-sign={r.wad > 0n ? "up" : r.wad < 0n ? "down" : "zero"}
                    style={{ width: `${hasNeg ? share / 2 : share}%` }}
                  />
                </span>
                <RateFigure wad={r.wad} className={styles.nowValue} />
              </li>
            );
          })}
        </ul>
      )}
    </figure>
  );
}
