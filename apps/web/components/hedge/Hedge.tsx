"use client";

import {
  hedgeRow,
  isoDate,
  printFromJson,
  ticket,
  usdc,
  validExpiries,
  warmupAnchor,
  type HedgeMarket,
  type HedgeRow,
} from "@funding/feed-client";
import {
  lastBoundary,
  maxOpenNotional,
  quoteOpen,
  validExpiries as networkExpiries,
  type OpenQuote,
} from "@funding/sdk";
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Amount, AnnualInline, Rate } from "@/components/trading/Figures";
import styles from "@/components/trading/Trading.module.css";
import { ScreenSkeleton } from "@/components/ui/Skeleton";
import { Disclosures } from "@/components/ui/Disclosures";
import { PrivateModelNotice } from "@/components/ui/PrivateModelNotice";
import { SignLabel } from "@/components/ui/SignLabel";
import { MARKETS } from "@/config/markets";
import { HedgeResponseSchema, type HedgeResponse } from "@/lib/hedge/extract";
import { NETWORK } from "@/lib/chain/network";
import { usdcFloor } from "@/lib/money";
import { useChain } from "@/lib/client/chain";
import { useFunding } from "@/lib/client/funding";
import { orPrivate } from "@/lib/privateModel";
import { shortAddress, useWallet } from "@/lib/client/wallet";
import { dayMonth, hhmm, stamp } from "@/lib/time";
import own from "./Hedge.module.css";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

type Load =
  | { kind: "idle" }
  | { kind: "loading"; address: string }
  | { kind: "ok"; body: HedgeResponse }
  | { kind: "error"; address: string; error: string };

export function Hedge({ initialAddress }: { initialAddress: string | null }) {
  const { account } = useWallet();
  const [text, setText] = useState(initialAddress ?? "");
  // A deep link starts in "loading" on the server too, so the reserved results area is in the
  // first paint and the result does not push the page down when it arrives.
  const [load, setLoad] = useState<Load>(() =>
    initialAddress && BASE58.test(initialAddress)
      ? { kind: "loading", address: initialAddress }
      : { kind: "idle" },
  );
  const id = useId();

  const read = useCallback(async (address: string) => {
    setLoad({ kind: "loading", address });
    const url = new URL(window.location.href);
    url.searchParams.set("address", address);
    window.history.replaceState(null, "", url);
    try {
      const res = await fetch(`/api/hedge?address=${encodeURIComponent(address)}`, {
        cache: "no-store",
      });
      const json: unknown = await res.json();
      if (!res.ok) throw new Error((json as { error?: string }).error ?? `HTTP ${res.status}`);
      setLoad({ kind: "ok", body: HedgeResponseSchema.parse(json) });
    } catch (e) {
      setLoad({ kind: "error", address, error: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => {
    if (initialAddress && BASE58.test(initialAddress)) {
      queueMicrotask(() => void read(initialAddress));
    }
  }, [initialAddress, read]);

  const valid = BASE58.test(text.trim());
  return (
    <div className={own.page}>
      <form
        className={own.hero}
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void read(text.trim());
        }}
      >
        <div className={own.heroField}>
          <label className={own.heroLabel} htmlFor={`${id}-a`}>
            Phoenix authority address
          </label>
          <div className={own.heroRow}>
            <div className={`${styles.inputWrap} ${own.heroInput}`}>
              <input
                id={`${id}-a`}
                className={styles.address}
                autoComplete="off"
                spellCheck={false}
                placeholder="The wallet that owns the Phoenix account"
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-describedby={`${id}-h`}
              />
            </div>
            <button type="submit" className={own.read} disabled={!valid}>
              Read positions
            </button>
            {account ? (
              <button
                type="button"
                className={own.use}
                onClick={() => {
                  setText(account.address);
                  void read(account.address);
                }}
              >
                Use {shortAddress(account.address)}
              </button>
            ) : null}
          </div>
          <p id={`${id}-h`} className={own.heroHelp}>
            Read-only. This screen reads your Phoenix perp positions and proposes the matching swap.
            It never signs for, changes or controls a Phoenix position, and asks for no permission.
          </p>
        </div>
      </form>

      {load.kind === "idle" ? (
        <div className={own.idle} aria-hidden="true">
          {["Your Phoenix perp", "The matching swap"].map((t) => (
            <div key={t}>
              <span>{t}</span>
              <i style={{ width: "46%" }} />
              <i style={{ width: "70%" }} />
              <i style={{ width: "58%" }} />
            </div>
          ))}
        </div>
      ) : (
        <div className={`${own.results} ${load.kind === "error" ? "" : styles.results}`}>
          {load.kind === "loading" ? (
            <ScreenSkeleton
              cells={4}
              note={`Reading ${shortAddress(load.address)} from Phoenix…`}
            />
          ) : load.kind === "error" ? (
            <p className={styles.error} role="alert">
              {load.error}
            </p>
          ) : (
            <Result body={load.body} />
          )}
        </div>
      )}

      <div className={own.fine}>
        <Caveats />
        <Disclosures />
      </div>
    </div>
  );
}

function useMarkets(): (symbol: string) => HedgeMarket {
  const { snapshot } = useFunding();
  const bySymbol = useMemo(() => {
    const out = new Map<string, HedgeMarket>();
    for (const cfg of MARKETS) {
      const m = snapshot.markets.find((x) => x.symbol === cfg.symbol);
      if (!m || !m.ok) {
        out.set(cfg.symbol, { listed: cfg.mvp, latest: null, anchor: null });
        continue;
      }
      out.set(cfg.symbol, {
        listed: cfg.mvp,
        latest: { wad: BigInt(m.last.wad), boundary: m.last.boundary },
        anchor: cfg.mvp ? orPrivate(() => warmupAnchor(m.recent.map(printFromJson))) : null,
      });
    }
    return out;
  }, [snapshot]);
  return useCallback(
    (s: string) => bySymbol.get(s) ?? { listed: false, latest: null, anchor: null },
    [bySymbol],
  );
}

/** Base lots as asset units: 1,382 lots at 2 decimals is "13.82". */
function units(lots: bigint, decimals: number | null): string {
  if (decimals === null || decimals < 0) return `${lots} lots`;
  const a = lots < 0n ? -lots : lots;
  const s = a.toString().padStart(decimals + 1, "0");
  return decimals === 0 ? s : `${s.slice(0, -decimals)}.${s.slice(-decimals)}`;
}

function Result({ body }: { body: HedgeResponse }) {
  const marketOf = useMarkets();
  // Public edition: the proposal needs the private pricing model.
  const rows = orPrivate(() =>
    body.positions.map((p) => ({
      json: p,
      row: hedgeRow(
        {
          subaccount: p.subaccount,
          symbol: p.symbol,
          baseLots: BigInt(p.baseLots),
          markTicks: p.markTicks === null ? null : BigInt(p.markTicks),
          tickSize: p.tickSize === null ? null : BigInt(p.tickSize),
        },
        marketOf(p.symbol),
      ),
    })),
  );
  if (rows === null) {
    return <PrivateModelNotice path={`/app/hedge?address=${encodeURIComponent(body.authority)}`} />;
  }
  const main = rows.filter((r) => r.row.status !== "unlisted");
  const other = rows.filter((r) => r.row.status === "unlisted");
  const subs = new Set(body.positions.map((p) => p.subaccount)).size;

  return (
    <>
      <p className={own.meta}>
        {shortAddress(body.authority)}: Phoenix trader state at slot {body.traderSlot}, marks from
        the perp asset map at slot {body.markSlot}. {body.positions.length} open perp position
        {body.positions.length === 1 ? "" : "s"}
        {subs > 0 ? ` in ${subs} subaccount${subs === 1 ? "" : "s"}` : ""}.
      </p>
      {!body.traderExists ? (
        <div className={styles.panel}>
          <p className={styles.muted}>
            Phoenix has no trader account for this address, so there is nothing to hedge.
          </p>
        </div>
      ) : body.positions.length === 0 ? (
        <div className={styles.panel}>
          <p className={styles.muted}>This Phoenix account holds no open perp position.</p>
        </div>
      ) : null}
      {main.map(({ json, row }) => (
        <PositionCard
          key={`${json.subaccount}-${json.symbol}`}
          row={row}
          baseLotDecimals={json.baseLotDecimals}
        />
      ))}
      {other.length > 0 ? <Unlisted rows={other} marketOf={marketOf} /> : null}
    </>
  );
}

const subLabel = (i: number) => (i === 0 ? "cross margin" : `isolated subaccount ${i}`);

function FundingLine({ row }: { row: HedgeRow }) {
  const f = row.funding;
  if (!f) return <dd className={styles.muted}>Not read</dd>;
  const long = row.position.baseLots > 0n;
  const pays = f.perHour < 0n;
  return (
    <dd>
      <Amount atoms={f.perHour} dp={4} /> per hour, <Amount atoms={f.perDay} dp={2} /> per day
      <div className={styles.faint}>
        At the latest print, <Rate wad={f.print} /> per hour
        <AnnualInline wad={f.print} />: your {long ? "long" : "short"}{" "}
        {f.perHour === 0n ? "neither pays nor receives" : pays ? "pays" : "receives"}. A long pays a
        positive print.
      </div>
    </dd>
  );
}

function PositionCard({ row, baseLotDecimals }: { row: HedgeRow; baseLotDecimals: number | null }) {
  const p = row.position;
  const long = p.baseLots > 0n;
  const { snapshot } = useFunding();
  const m = snapshot.markets.find((x) => x.symbol === p.symbol);
  const last = m && m.ok ? m.last.boundary : null;
  const [expiryPick, setExpiryPick] = useState<number | null>(null);
  const id = useId();
  const prop = row.proposal;
  const expiries = last !== null ? validExpiries(last) : [];
  const expiry = prop
    ? (expiries.find((e) => e.boundary === expiryPick) ?? {
        boundary: prop.expiry,
        prints: prop.tenor,
      })
    : null;
  const anchor = useMemo(
    () => (m && m.ok ? orPrivate(() => warmupAnchor(m.recent.map(printFromJson))) : null),
    [m],
  );
  const t =
    prop && expiry && prop.ticket && anchor?.ok && m && m.ok
      ? expiry.boundary === prop.expiry
        ? prop.ticket
        : orPrivate(() =>
            ticket({
              side: prop.side,
              notional: prop.notional,
              margin: null,
              tenor: expiry.prints,
              anchor: anchor.anchor,
              latestPrint: BigInt(m.last.wad),
            }),
          )
      : null;
  const net = useNetworkQuote(p.symbol, prop?.side ?? null, prop?.notional ?? null, expiryPick);
  const markAtoms =
    p.markTicks !== null && p.tickSize !== null && baseLotDecimals !== null
      ? p.markTicks * p.tickSize * 10n ** BigInt(baseLotDecimals)
      : null;

  return (
    <article className={own.card} aria-labelledby={`${id}-h`}>
      <div className={own.cardHead}>
        <h2 id={`${id}-h`} className={own.cardTitle}>
          {p.symbol}-PERP {long ? "long" : "short"} {units(p.baseLots, baseLotDecimals)} {p.symbol}
        </h2>
        <span className={own.tag}>{subLabel(p.subaccount)}</span>
      </div>
      <div className={own.cardBody}>
        <section className={own.side} aria-label="On Phoenix">
          <h3 className={own.sideTitle}>On Phoenix</h3>
          <dl className={own.rows}>
            <div>
              <dt>Notional at mark</dt>
              <dd>
                {row.notional !== null ? `${usdc(row.notional)} USDC` : "Mark not read"}
                {markAtoms !== null ? (
                  <div className={styles.faint}>
                    mark {usdc(markAtoms, 2)} USDC per {p.symbol}
                  </div>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>Funding on Phoenix</dt>
              <FundingLine row={row} />
            </div>
          </dl>
        </section>
        <section className={own.side} aria-label="Proposed swap">
          {row.status === "below-min" ? (
            <p className={styles.callout}>
              <strong>Below the minimum size.</strong> The smallest position is 100 USDC of
              notional, so no swap is proposed.
            </p>
          ) : row.status === "no-mark" ? (
            <p className={styles.muted}>No mark price was read for this market, so no proposal.</p>
          ) : row.status === "no-print" ? (
            <p className={styles.muted}>
              Phoenix&rsquo;s latest print was not read, so no proposal.
            </p>
          ) : prop && expiry ? (
            <>
              <h3 className={own.sideTitle}>Proposed swap</h3>
              <dl className={own.rows}>
                <div>
                  <dt>Side</dt>
                  <dd>
                    {prop.side === 1n ? "Long Floating" : "Short Floating"}
                    <div className={styles.faint}>
                      {prop.side === 1n
                        ? "Receives the print, pays fixed: offsets what your long pays."
                        : "Pays the print, receives fixed: offsets what your short receives."}
                    </div>
                  </dd>
                </div>
                <div>
                  <dt>Notional</dt>
                  <dd>
                    {usdc(prop.notional)} USDC
                    {prop.capped ? (
                      <div className={styles.faint}>
                        The most one position can be. {usdc(prop.unhedged)} USDC stays unhedged; the
                        app does not split it into several positions.
                      </div>
                    ) : (
                      <div className={styles.faint}>
                        The perp notional rounded down to whole USDC.
                      </div>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>
                    <label htmlFor={`${id}-e`}>Expiry, 00:00 UTC</label>
                  </dt>
                  <dd>
                    {net ? (
                      <select
                        id={`${id}-e`}
                        className={styles.select}
                        value={net.expiry}
                        onChange={(e) => setExpiryPick(Number(e.target.value))}
                      >
                        {net.expiries.map((e) => (
                          <option key={e.boundary} value={e.boundary}>
                            {dayMonth(e.boundary)} {isoDate(e.boundary).slice(0, 4)} · {e.prints}{" "}
                            prints
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        id={`${id}-e`}
                        className={styles.select}
                        value={expiry.boundary}
                        onChange={(e) => setExpiryPick(Number(e.target.value))}
                      >
                        {expiries.map((e) => (
                          <option key={e.boundary} value={e.boundary}>
                            {dayMonth(e.boundary)} {isoDate(e.boundary).slice(0, 4)} · {e.prints}{" "}
                            prints
                          </option>
                        ))}
                      </select>
                    )}
                  </dd>
                </div>
                {net ? (
                  <NetworkFigures net={net} notional={prop.notional} />
                ) : t ? (
                  <>
                    <div>
                      <dt>Indicative fixed rate</dt>
                      <dd>
                        <Rate wad={t.quote} /> per hour
                        <AnnualInline wad={t.quote} />
                        {!t.withinCap ? <div className={styles.error}>Outside the cap</div> : null}
                      </dd>
                    </div>
                    <div>
                      <dt>Opening fee ({t.feeBps.toString()} bps)</dt>
                      <dd>{usdc(t.fee)} USDC</dd>
                    </div>
                    <div>
                      <dt>Margin: im, mm</dt>
                      <dd>
                        {usdc(t.im)} USDC, {usdc(t.mm)} USDC
                      </dd>
                    </div>
                  </>
                ) : (
                  <div>
                    <dt>Indicative fixed rate</dt>
                    <dd className={styles.muted}>
                      {prop.quoteUnavailable === "ceiling"
                        ? "Unavailable: a print in the last 168 hours is above the 0.10% hard ceiling"
                        : "Unavailable: the last 168 hours of Phoenix prints are not complete"}
                    </dd>
                  </div>
                )}
                {net ? null : (
                  <div>
                    <dt>Pool capacity</dt>
                    <dd className={styles.muted}>Checked after launch: no pool exists yet</dd>
                  </div>
                )}
              </dl>
              <div className={own.go}>
                <Link
                  className={own.open}
                  href={`/app/trade?market=${p.symbol}&side=${prop.side === 1n ? "long" : "short"}&notional=${usdc(prop.notional, 0).replace(/,/g, "")}&expiry=${net ? net.expiry : expiry.boundary}`}
                >
                  Open in Trade
                </Link>
                <p className={styles.faint}>
                  Fills the Trade ticket. Nothing is sent from this screen
                  {net
                    ? `; quoted by the program on ${NETWORK?.name ?? "the test network"}, with test USDC`
                    : last !== null
                      ? `; prints counted from ${hhmm(last)} UTC`
                      : ""}
                  .
                </p>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </article>
  );
}

interface NetworkQuote {
  network: string;
  expiries: { boundary: number; prints: number }[];
  expiry: number;
  quote: OpenQuote | null;
  /** Why no quote, as the program would say it. */
  quoteError: string | null;
  feeBps: number;
  /** The most this side can open at this expiry now, and the market's open-interest room. */
  maxNotional: bigint;
  room: bigint;
}

/**
 * On a test network (P6 task 10), the proposal is quoted by the program on that network's live
 * market, as Trade would quote it, instead of the pre-launch model: its own expiries, rate, fee,
 * margins and the pool's capacity. Null when there is no network or the market is not there.
 */
function useNetworkQuote(
  symbol: string,
  askSide: bigint | null,
  notional: bigint | null,
  pick: number | null,
): NetworkQuote | null {
  const { network, snapshot, math } = useChain();
  return useMemo(() => {
    if (
      !NETWORK ||
      !network ||
      askSide === null ||
      notional === null ||
      math !== "ready" ||
      !snapshot?.configData
    ) {
      return null;
    }
    const view = snapshot.markets.find(
      (v) => v.symbol === symbol && v.market !== null && v.data !== null,
    );
    if (!view) return null;
    const m = view.market!;
    const now = snapshot.now;
    const last = Number(lastBoundary(m));
    const expiries = networkExpiries(m, now).map((e) => ({
      boundary: Number(e),
      prints: (Number(e) - last) / 3600,
    }));
    if (expiries.length === 0) return null;
    const expiry =
      expiries.find((e) => e.boundary === pick)?.boundary ??
      expiries[Math.min(6, expiries.length - 1)]!.boundary;
    const side = askSide === 1n ? 1 : -1;
    const args = { side, notional, expiryBoundary: BigInt(expiry) } as const;
    let quote: OpenQuote | null = null;
    let quoteError: string | null = null;
    try {
      quote = quoteOpen(view.data!, snapshot.configData, args, now);
    } catch {
      quoteError = "The program quotes no rate for this size and expiry now.";
    }
    return {
      network: network.name,
      expiries,
      expiry,
      quote,
      quoteError,
      feeBps: m.params.openFeeBps,
      maxNotional: maxOpenNotional(
        view.data!,
        snapshot.configData,
        { side, expiryBoundary: BigInt(expiry) },
        now,
      ),
      room: m.params.maxOi > m.grossOi ? m.params.maxOi - m.grossOi : 0n,
    };
  }, [network, snapshot, math, symbol, askSide, notional, pick]);
}

function NetworkFigures({ net, notional }: { net: NetworkQuote; notional: bigint }) {
  return (
    <>
      <div>
        <dt>Fixed rate, live on {net.network}</dt>
        <dd>
          {net.quote ? (
            <>
              <Rate wad={net.quote.fixedRate} /> per hour
              <AnnualInline wad={net.quote.fixedRate} />
            </>
          ) : (
            <span className={styles.muted}>{net.quoteError}</span>
          )}
        </dd>
      </div>
      {net.quote ? (
        <>
          <div>
            <dt>Opening fee ({net.feeBps} bps)</dt>
            <dd>{usdc(net.quote.fee)} USDC</dd>
          </div>
          <div>
            <dt>Margin: im, mm</dt>
            <dd>
              {usdc(net.quote.im)} USDC, {usdc(net.quote.mm)} USDC
            </dd>
          </div>
        </>
      ) : null}
      <div>
        <dt>Pool capacity</dt>
        <dd>
          {usdc(net.room, 0)} USDC of open interest left
          <div className={notional > net.maxNotional ? styles.error : styles.faint}>
            {notional > net.maxNotional
              ? `Larger than this side can open now: at most ${usdcFloor(net.maxNotional, 0)} USDC.`
              : `Within what this side can open now (at most ${usdcFloor(net.maxNotional, 0)} USDC).`}
          </div>
        </dd>
      </div>
    </>
  );
}

function Unlisted({
  rows,
  marketOf,
}: {
  rows: { json: HedgeResponse["positions"][number]; row: HedgeRow }[];
  marketOf: (s: string) => HedgeMarket;
}) {
  return (
    <section className={styles.panel} aria-labelledby="unlisted-h">
      <div className={styles.panelHead}>
        <h2 id="unlisted-h" className={styles.panelTitle}>
          No rate market for these assets
        </h2>
        <span className={styles.tagPlain}>{rows.length}</span>
      </div>
      <p className={styles.muted}>
        PerpFunding plans rate markets for SOL, BTC and ETH only. These positions are shown with no
        proposal.
      </p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Perp</th>
              <th scope="col">Size</th>
              <th scope="col">Notional</th>
              <th scope="col">Funding per hour</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ json, row }) => (
              <tr key={`${json.subaccount}-${json.symbol}`}>
                <td>
                  {json.symbol}
                  <div className={styles.faint}>{subLabel(json.subaccount)}</div>
                </td>
                <td className="num">
                  {row.position.baseLots > 0n ? "long " : "short "}
                  {units(row.position.baseLots, json.baseLotDecimals)}
                </td>
                <td className="num">{row.notional !== null ? usdc(row.notional) : "not read"}</td>
                <td>
                  {row.funding ? (
                    <Amount atoms={row.funding.perHour} dp={4} />
                  ) : (
                    <span className={styles.faint}>
                      {marketOf(json.symbol).latest ? "" : "not read here"}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Caveats() {
  const { snapshot } = useFunding();
  const latest = snapshot.markets.find((m) => m.ok);
  return (
    <section className={own.caveats} aria-labelledby="caveats-h">
      <h2 id="caveats-h" className={own.caveatsTitle}>
        How close the match is
      </h2>
      <ol className={own.caveatList}>
        <li>
          The swap&rsquo;s notional is fixed in USDC. The perp&rsquo;s notional moves with price, so
          the match drifts.
        </li>
        <li>Each print is capped at ±0.04% per hour here. Phoenix&rsquo;s cap is higher.</li>
        <li>
          The print uses Phoenix&rsquo;s mark at the moment of sync, which can differ slightly from
          the mark at settlement.
        </li>
      </ol>
      <div className={own.caveatText}>
        <p>
          Fees are charged on open and on early close. The swap ends at its expiry; the perp does
          not. <strong>Price exposure is not hedged:</strong> only the funding part of the perp is.
        </p>
        <p>
          Funding figures use Phoenix&rsquo;s latest hourly print
          {latest && latest.ok ? ` (${stamp(latest.last.boundary)})` : ""}, Phoenix, external. No
          estimate of the hour in progress is shown.
        </p>
      </div>
      <SignLabel />
    </section>
  );
}
