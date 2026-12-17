"use client";

import { lastBoundary, marketState, valuation } from "@funding/sdk";
import { usdc } from "@funding/feed-client";
import Link from "next/link";
import { useState } from "react";
import { PrintChart } from "@/components/charts/PrintChart";
import { Rate } from "@/components/trading/Figures";
import { FeedBadge } from "@/components/ui/FeedBadge";
import { SignLabel } from "@/components/ui/SignLabel";
import { useChain } from "@/lib/client/chain";
import { useApiMarkets, useApiPrints } from "@/lib/client/marketsApi";
import type { ApiMean } from "@/lib/marketsApi";
import { dayMonth, stamp } from "@/lib/time";
import { Annual } from "./Annual";
import styles from "./Markets.module.css";

const STATE_TEXT: Record<string, string> = {
  Fresh: "Open",
  Warmup: "Warm-up",
  Late: "Late",
  SyncPaused: "Sync paused",
  Insolvent: "Insolvent",
  Frozen: "Frozen",
};

/**
 * The test network's markets as the program holds them (06 §6.5 "Markets": feed badge from the
 * account, `LP_NAV`, remaining capacity), above Phoenix's real funding history. The same table
 * style as Phoenix's below, labelled apart: these rates are the program's applied prints.
 */
const HOUR = 3600;
const WEEK = 7 * 24 * HOUR;

/** A mean of applied prints from the API, with its simple annual figure; a dash when none. */
function MeanCell({ m, loading }: { m: ApiMean | null | undefined; loading: boolean }) {
  if (loading)
    return (
      <span className={styles.skelCell} aria-label="Loading">
        <span className="skeleton" style={{ width: "9ch" }} />
        <span className="skeleton" style={{ width: "12ch" }} />
      </span>
    );
  if (m === undefined) return <span className={styles.dim}>unavailable</span>;
  if (m === null) return <span className={styles.dim}>no prints</span>;
  return (
    <>
      <Rate wad={m.value} dp={5} />
      <Annual wad={m.value} className={styles.annual} />
    </>
  );
}

export function LiveMarkets() {
  const { network, snapshot, math, stale } = useChain();
  const api = useApiMarkets();
  const live = snapshot?.markets.filter((m) => m.market !== null) ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const shown = picked ?? live.find((v) => (v.market?.lastK ?? 0) > 0)?.symbol ?? null;
  // The chart's window starts on an hour, so the request (and its poll) stays the same all hour.
  const nowHour = snapshot ? Number(snapshot.now) - (Number(snapshot.now) % HOUR) : 0;
  const prints = useApiPrints(snapshot ? shown : null, nowHour - WEEK);
  if (!network) return null;
  const apiOf = (symbol: string) =>
    api.kind === "ok" ? api.data.find((a) => a.symbol === symbol) : undefined;
  const shownMarket = live.find((v) => v.symbol === shown)?.market ?? null;
  return (
    <section className={styles.livePanel} aria-labelledby="live-h">
      <div className={styles.tableHead}>
        <h2 id="live-h" className={styles.tableTitle}>
          On {network.name}
        </h2>
        <span className={styles.sectionSub}>
          {network.name === "localnet"
            ? "Test USDC. Prints on this network are synthetic."
            : "Test USDC. Prints are Phoenix mainnet's, relayed to this network."}
        </span>
      </div>
      {api.kind === "ok" && api.stale ? (
        <p className={styles.apiNote} role="status">
          Indexer behind: averages and history may lag. Balances and positions are read from the
          chain.
        </p>
      ) : api.kind === "error" ? (
        <p className={styles.apiNote} role="status">
          Averages and history are unavailable: the funding API did not answer. Everything else is
          read from the chain.
        </p>
      ) : null}
      {!snapshot || math !== "ready" ? (
        <div className={styles.skelTable} aria-busy="true">
          {[0, 1].map((i) => (
            <div key={i} aria-hidden="true">
              <span className="skeleton" style={{ width: "10ch" }} />
              <span className="skeleton" style={{ width: "6ch" }} />
              <span className="skeleton" style={{ width: "14ch" }} />
              <span className="skeleton" style={{ width: "12ch" }} />
              <span className="skeleton" style={{ width: "12ch" }} />
            </div>
          ))}
          <p className={styles.tableNote} role="status">
            Reading the network…
          </p>
        </div>
      ) : live.length === 0 ? (
        <p className={styles.tableNote}>No market exists on this network yet.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col" className={styles.text}>
                  Market
                </th>
                <th scope="col" className={styles.text}>
                  Feed
                </th>
                <th scope="col" className={`${styles.text} ${styles.wide}`}>
                  State
                </th>
                <th scope="col">Last applied print</th>
                <th scope="col">24 h mean</th>
                <th scope="col" className={styles.wide}>
                  7 d mean
                </th>
                <th scope="col" className={styles.wide}>
                  Anchor
                </th>
                <th scope="col" className={styles.wide}>
                  Pool value
                </th>
                <th scope="col" className={styles.wide}>
                  Capacity left
                </th>
                <th scope="col" className={styles.wide}>
                  Expiries
                </th>
                <th scope="col">
                  <span className="sr-only">Trade</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {live.map((v) => {
                const m = v.market!;
                const st = snapshot.config
                  ? marketState(m, snapshot.config, snapshot.now).state
                  : null;
                const nav = valuation(v.data!, snapshot.now).nav;
                const latest = m.ring[(m.ringPos + m.ring.length - 1) % m.ring.length] ?? 0n;
                const room = m.params.maxOi > m.grossOi ? m.params.maxOi - m.grossOi : 0n;
                const a = apiOf(v.symbol);
                const loading = api.kind === "loading";
                // Raw beyond the cap: the API's latest print, when it is the ring's latest.
                const capped =
                  a?.latest && a.latest.k === m.lastK && a.latest.raw !== a.latest.effective
                    ? a.latest.raw
                    : null;
                const exp = a?.validExpiries ?? [];
                return (
                  <tr key={v.symbol}>
                    <th scope="row" className={`${styles.text} ${styles.cSym}`}>
                      <button
                        type="button"
                        className={styles.symbolBtn}
                        aria-pressed={v.symbol === shown}
                        onClick={() => setPicked(v.symbol)}
                        title="Show its applied prints below"
                      >
                        <span className={styles.symbol}>{v.symbol}-PERP</span>
                      </button>
                    </th>
                    <td className={`${styles.text} ${styles.cFeed}`}>
                      <FeedBadge state={{ kind: "live", market: m, now: snapshot.now, stale }} />
                    </td>
                    <td className={`${styles.text} ${styles.wide}`}>
                      {st ? (STATE_TEXT[st] ?? st) : ""}
                    </td>
                    <td
                      title={stamp(Number(lastBoundary(m)))}
                      className={styles.cLast}
                      data-label="Last applied print"
                    >
                      {m.lastK > 0 ? (
                        <>
                          <Rate wad={latest} dp={5} />
                          <Annual wad={latest} className={styles.annual} />
                          {capped !== null ? (
                            <span className={styles.annual}>
                              capped: raw <Rate wad={capped} dp={5} />
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <span className={styles.dim}>none yet</span>
                      )}
                    </td>
                    <td className={styles.cMean} data-label="24 h mean">
                      <MeanCell m={a === undefined ? undefined : a.mean24h} loading={loading} />
                    </td>
                    <td className={styles.wide}>
                      <MeanCell m={a === undefined ? undefined : a.mean7d} loading={loading} />
                    </td>
                    <td className={styles.wide}>
                      <Rate wad={m.anchor} dp={5} />
                      <Annual wad={m.anchor} className={styles.annual} />
                    </td>
                    <td className={`num ${styles.wide}`}>{usdc(nav, 0)} USDC</td>
                    <td className={`num ${styles.wide}`}>{usdc(room, 0)} USDC</td>
                    <td className={`num ${styles.wide}`}>
                      {loading ? (
                        <span className="skeleton" style={{ width: "3ch" }} aria-label="Loading" />
                      ) : a === undefined ? (
                        <span className={styles.dim}>unavailable</span>
                      ) : exp.length === 0 ? (
                        <span className={styles.dim}>none</span>
                      ) : (
                        <>
                          {exp.length}
                          <span className={styles.annual}>
                            {dayMonth(exp[0]!)} to {dayMonth(exp[exp.length - 1]!)}
                          </span>
                        </>
                      )}
                    </td>
                    <td className={`${styles.go} ${styles.cGo}`}>
                      <Link href={`/app/trade?market=${v.symbol}`} className={styles.goBtn}>
                        Trade
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {shown !== null && shownMarket !== null && snapshot ? (
        <div className={styles.liveHistory}>
          {prints.kind === "ok" && prints.data.length > 0 ? (
            <PrintChart
              prints={prints.data.map((p) => ({ boundary: p.boundary, wad: p.raw }))}
              from={Math.max(nowHour - WEEK, prints.data[0]!.boundary)}
              to={prints.data[prints.data.length - 1]!.boundary}
              cap={shownMarket.params.cap}
              label={`${shown}-PERP applied prints on ${network.name}, last 7 days`}
              series="Applied print"
              capMode="raw"
              capToggle={false}
              toolbar={
                <span className={styles.sectionSub}>
                  {shown}-PERP applied prints, last 7 days · {prints.data.length} prints
                  {prints.stale ? " · indexer behind" : ""}
                </span>
              }
            />
          ) : (
            <p className={styles.tableNote}>
              {prints.kind === "loading"
                ? "Reading the applied prints…"
                : prints.kind === "error"
                  ? "The applied prints are unavailable: the funding API did not answer."
                  : `No print has been applied on ${shown}-PERP yet.`}
            </p>
          )}
        </div>
      ) : null}
      <div className={styles.tableFoot}>
        <SignLabel />
      </div>
    </section>
  );
}
