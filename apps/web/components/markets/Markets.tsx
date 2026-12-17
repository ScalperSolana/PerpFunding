"use client";

import {
  expiriesAt,
  pct,
  printStats,
  printsInWindow,
  type MarketHistory,
  type MeanJson,
  type Print,
} from "@funding/feed-client";
import { DEFAULTS } from "@funding/quant/params";
import { useMemo, useState } from "react";
import { PrintChart } from "@/components/charts/PrintChart";
import { RateFigure } from "@/components/ui/RateFigure";
import { NETWORK } from "@/lib/chain/network";
import { FeedBadge } from "@/components/ui/FeedBadge";
import { PageHeader } from "@/components/ui/PageHeader";
import { SignLabel } from "@/components/ui/SignLabel";
import { MARKETS } from "@/config/markets";
import { useFunding, useMarket } from "@/lib/client/funding";
import { useHistory } from "@/lib/client/history";
import { useNow } from "@/lib/client/useNow";
import { dayMonth, duration, hhmm, stamp } from "@/lib/time";
import { Annual } from "./Annual";
import { RANGES, RangeTabs, setQuery, type RangeKey } from "./controls";
import styles from "./Markets.module.css";

const CAP = DEFAULTS.cap;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A rate per hour with its simple annual figure on a second line (06 §6.5). */
function RateCell({ wad, sub }: { wad: bigint; sub?: string | undefined }) {
  return (
    <>
      <RateFigure wad={wad} />
      <Annual wad={wad} className={styles.annual} />
      {sub ? <span className={styles.annual}>{sub}</span> : null}
    </>
  );
}

const meanSub = (m: MeanJson) =>
  m.count === m.hours ? undefined : `${m.count} of ${m.hours} hours`;

export function Markets({
  initialSymbol,
  initialHistory,
}: {
  initialSymbol: string;
  initialHistory: MarketHistory | null;
}) {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [range, setRange] = useState<RangeKey>("7d");
  const market = MARKETS.find((m) => m.symbol === symbol) ?? MARKETS[0]!;
  const data = useMarket(symbol);
  const { prints, history, error } = useHistory(symbol, initialHistory);
  const now = useNow();

  const hours = RANGES.find((r) => r.key === range)!.hours;
  const end = prints?.at(-1)?.boundary ?? null;
  const shown = useMemo<Print[]>(
    () => (prints && end !== null ? printsInWindow(prints, end, hours) : []),
    [prints, end, hours],
  );
  const stats = useMemo(() => printStats(shown, CAP), [shown]);

  const pick = (s: string) => {
    setSymbol(s);
    setQuery({ market: s });
  };

  return (
    <>
      {NETWORK ? (
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle}>Phoenix mainnet funding</h2>
          <span className={styles.sectionSub}>
            {NETWORK.name === "localnet"
              ? "The real rates the test network's synthetic prints stand in for."
              : "The rates relayed to the test network."}
          </span>
        </div>
      ) : (
        <PageHeader
          compact
          title="Markets"
          lead="Phoenix's published hourly funding for each market, its means and history, and the expiries a position could use. Pool figures appear once a market and its pool exist."
          aside={<FeedBadge state={{ kind: "prelaunch" }} />}
        />
      )}

      <PhoenixTable value={symbol} onPick={pick} />

      {!market.mvp ? (
        <p className={styles.note} role="note">
          {market.symbol} is shown as Phoenix data only. No PerpFunding market is planned for it
          (open question Q50).
        </p>
      ) : null}

      <section className={styles.detail} aria-labelledby="detail-title">
        <div className={styles.detailHead}>
          <h2 id="detail-title" className={styles.detailTitle}>
            {market.symbol} <span className={styles.detailSub}>{market.name}</span>
          </h2>
          <span
            className={styles.source}
            title="Read from Phoenix's public API. Not a rate applied by PerpFunding."
          >
            Phoenix, external
          </span>
        </div>

        {data === undefined || !data.ok ? (
          <p className={styles.error} role="status">
            Phoenix funding for {market.symbol} could not be read
            {data && !data.ok ? ` (${data.error})` : ""}. The server retries every 30 seconds.
          </p>
        ) : (
          <dl className={styles.strip}>
            <div>
              <dt>Last print, per hour</dt>
              <dd className={styles.lead}>
                <RateFigure wad={BigInt(data.last.wad)} />
              </dd>
              <dd className={styles.sub}>
                <Annual wad={BigInt(data.last.wad)} />
                {BigInt(data.last.wad) > CAP || BigInt(data.last.wad) < -CAP ? (
                  <>
                    . Beyond the protocol cap: it would apply as{" "}
                    {pct(BigInt(data.last.wad) > 0n ? CAP : -CAP, 2)}%/h (
                    <Annual wad={BigInt(data.last.wad) > 0n ? CAP : -CAP} />)
                  </>
                ) : null}
              </dd>
            </div>
            <MeanStat label="24 h mean" m={data.means.h24} />
            <MeanStat label="7 d mean" m={data.means.d7} />
            <MeanStat label="30 d mean" m={data.means.d30} />
            <div>
              <dt>Last print boundary</dt>
              <dd className="num">{stamp(data.last.boundary)}</dd>
              <dd className={styles.sub}>
                settled {duration(data.last.ts - data.last.boundary)} after the hour
                {data.last.late ? ", outside the 5-minute matching window (05 §5.7)" : ""}
              </dd>
            </div>
            <div>
              <dt>Next print boundary</dt>
              {now === null ? (
                <dd className={styles.sub}>reading the clock…</dd>
              ) : (
                <>
                  <dd className="num">{stamp(Math.floor(now / 3600) * 3600 + 3600)}</dd>
                  <dd className={styles.sub}>
                    in {duration(Math.floor(now / 3600) * 3600 + 3600 - now)}
                  </dd>
                </>
              )}
            </div>
          </dl>
        )}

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
            <>
              <PrintChart
                prints={shown}
                from={end! - (hours - 1) * 3600}
                to={end!}
                cap={CAP}
                label={`${market.symbol} Phoenix funding per hour, last ${RANGES.find((r) => r.key === range)!.label}`}
                toolbar={<RangeTabs value={range} onChange={setRange} />}
              />
              <Stats stats={stats} hours={hours} />
            </>
          )}
        </div>

        <div className={styles.detailFoot}>
          <SignLabel />
          {data?.ok ? (
            <span className={styles.dim}>
              Phoenix API, read {stamp(data.fetchedAt)}
              {data.staleReason
                ? `; latest read failed: ${data.staleReason}`
                : "; the hour in progress is never estimated"}
            </span>
          ) : null}
        </div>
      </section>

      <div className={styles.split}>
        <section className={styles.panel} aria-labelledby="exp-title">
          <h2 id="exp-title" className={styles.panelTitle}>
            Valid expiries
          </h2>
          {now === null ? <p className={styles.dim}>Reading the clock…</p> : <Expiries now={now} />}
        </section>

        {NETWORK ? null : (
          <section className={styles.panel} aria-labelledby="pool-title">
            <h2 id="pool-title" className={styles.panelTitle}>
              Pool
            </h2>
            <dl className={styles.facts}>
              <div>
                <dt>Pool value (LP_NAV)</dt>
                <dd className={styles.after}>after launch</dd>
              </div>
              <div>
                <dt>Room for new positions (max_oi − gross_oi)</dt>
                <dd className={styles.after}>after launch</dd>
              </div>
            </dl>
            <p className={styles.small}>
              Each market will have its own USDC pool on the other side of every position. No pool
              exists yet, so these figures have no value to show. LP deposits are at risk: the pool
              can lose.
            </p>
          </section>
        )}
      </div>

      <p className={styles.footnote}>
        Rates are percent of notional per hour, as Phoenix publishes them; the simple annual figure
        is the hourly rate × 8,760, not compounded. Means are over the prints of the last 24, 168
        and 720 hours ending at the last print, with missing hours left out. The cap is the
        protocol&apos;s ±{pct(CAP, 2)}%/h per print (03 §3.2); Phoenix&apos;s own cap is higher.
      </p>
    </>
  );
}

/** Every market Phoenix publishes funding for here, one row each; a row selects it below. */
function PhoenixTable({ value, onPick }: { value: string; onPick: (s: string) => void }) {
  const { snapshot } = useFunding();
  return (
    <section className={styles.tablePanel} aria-label="Phoenix funding by market">
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col" className={styles.text}>
                Market
              </th>
              <th scope="col">Last print, per hour</th>
              <th scope="col" className={styles.wide}>
                24 h mean
              </th>
              <th scope="col" className={styles.wide}>
                7 d mean
              </th>
              <th scope="col" className={styles.wide}>
                30 d mean
              </th>
              <th scope="col" className={styles.wide}>
                Last print
              </th>
            </tr>
          </thead>
          <tbody>
            {MARKETS.map((m) => {
              const d = snapshot.markets.find((x) => x.symbol === m.symbol);
              const selected = m.symbol === value;
              return (
                <tr
                  key={m.symbol}
                  data-selected={selected ? "" : undefined}
                  onClick={() => onPick(m.symbol)}
                >
                  <th scope="row" className={styles.text}>
                    <button
                      type="button"
                      className={styles.rowPick}
                      aria-pressed={selected}
                      onClick={(e) => {
                        e.stopPropagation();
                        onPick(m.symbol);
                      }}
                    >
                      <span className={styles.symbol}>{m.symbol}</span>
                      <span className={styles.name}>
                        {m.name}
                        {m.mvp ? "" : ", Phoenix data only"}
                      </span>
                    </button>
                  </th>
                  {d?.ok ? (
                    <>
                      <td>
                        <RateCell wad={BigInt(d.last.wad)} />
                      </td>
                      <td className={styles.wide}>
                        {d.means.h24.wad === null ? (
                          "no prints"
                        ) : (
                          <RateCell wad={BigInt(d.means.h24.wad)} sub={meanSub(d.means.h24)} />
                        )}
                      </td>
                      <td className={styles.wide}>
                        {d.means.d7.wad === null ? (
                          "no prints"
                        ) : (
                          <RateCell wad={BigInt(d.means.d7.wad)} sub={meanSub(d.means.d7)} />
                        )}
                      </td>
                      <td className={styles.wide}>
                        {d.means.d30.wad === null ? (
                          "no prints"
                        ) : (
                          <RateCell wad={BigInt(d.means.d30.wad)} sub={meanSub(d.means.d30)} />
                        )}
                      </td>
                      <td className={`num ${styles.wide}`}>{hhmm(d.last.boundary)} UTC</td>
                    </>
                  ) : (
                    <td colSpan={5} className={styles.dim}>
                      no data
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MeanStat({ label, m }: { label: string; m: MeanJson }) {
  return (
    <div>
      <dt>{label}</dt>
      {m.wad === null ? (
        <dd className={styles.sub}>no prints</dd>
      ) : (
        <>
          <dd>
            <RateFigure wad={BigInt(m.wad)} />
          </dd>
          <dd className={styles.sub}>
            <Annual wad={BigInt(m.wad)} />
          </dd>
        </>
      )}
      <dd className={styles.sub}>
        {m.count === m.hours ? `${m.count} prints` : `${m.count} of ${m.hours} hours`}
      </dd>
    </div>
  );
}

function Stats({ stats, hours }: { stats: ReturnType<typeof printStats>; hours: number }) {
  const share = (n: number) =>
    stats.count === 0 ? "–" : `${((n * 100) / stats.count).toFixed(1)}%`;
  const capped = stats.cappedHigh + stats.cappedLow;
  return (
    <dl className={styles.stats}>
      <div>
        <dt>Prints</dt>
        <dd className="num">
          {stats.count === hours ? stats.count : `${stats.count} of ${hours}`}
        </dd>
      </div>
      <div>
        <dt>Positive hours</dt>
        <dd>
          <span className="num">{share(stats.positive)}</span>
          <span className={styles.dim}>
            {stats.positive} positive, {stats.negative} negative
            {stats.zero ? `, ${stats.zero} zero` : ""}
          </span>
        </dd>
      </div>
      <div>
        <dt>Lowest</dt>
        <dd>
          {stats.min ? (
            <>
              <RateFigure wad={stats.min.wad} />
              <Annual wad={stats.min.wad} className={styles.dim} />
              <span className={styles.dim}>{stamp(stats.min.boundary)}</span>
            </>
          ) : (
            "–"
          )}
        </dd>
      </div>
      <div>
        <dt>Highest</dt>
        <dd>
          {stats.max ? (
            <>
              <RateFigure wad={stats.max.wad} />
              <Annual wad={stats.max.wad} className={styles.dim} />
              <span className={styles.dim}>{stamp(stats.max.boundary)}</span>
            </>
          ) : (
            "–"
          )}
        </dd>
      </div>
      <div>
        <dt>Would have been capped at ±{pct(CAP, 2)}%/h</dt>
        <dd>
          <span className="num">{capped}</span>
          <span className={styles.dim}>
            {capped === 0
              ? "every print was inside the cap"
              : `${stats.cappedHigh} above, ${stats.cappedLow} below`}
          </span>
        </dd>
      </div>
    </dl>
  );
}

function Expiries({ now }: { now: number }) {
  const last = Math.floor(now / 3600) * 3600;
  const xs = expiriesAt(now);
  return (
    <>
      <p className={styles.small}>
        00:00 UTC dates 24 to 744 prints (1 to 31 days) after the last boundary, {hhmm(last)} UTC:{" "}
        {xs.length} open now.
      </p>
      <ul className={styles.expiries}>
        {xs.map((x) => {
          const d = new Date(x.boundary * 1000);
          return (
            <li key={x.boundary}>
              <span className={styles.expDate}>
                {WEEKDAY[d.getUTCDay()]} {dayMonth(x.boundary)}
              </span>
              <span className={`num ${styles.dim}`}>{x.prints} prints</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
