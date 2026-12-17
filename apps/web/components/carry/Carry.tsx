"use client";

import { parseUsdc, pct, signedPct, simpleAnnual, usdc } from "@funding/feed-client";
import { DEFAULTS } from "@funding/quant/params";
import {
  FundingProgramError,
  lastBoundary,
  maxOpenNotional,
  pending,
  quoteOpen,
  validExpiries,
  valuation,
  type OpenQuote,
} from "@funding/sdk";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { setQuery } from "@/components/markets/controls";
import { Amount, Rate } from "@/components/trading/Figures";
import { Disclosures } from "@/components/ui/Disclosures";
import { PageHeader } from "@/components/ui/PageHeader";
import { SignLabel } from "@/components/ui/SignLabel";
import { MARKETS } from "@/config/markets";
import {
  CARRY_SIDE,
  CARRY_SIDE_NAME,
  carryAction,
  carryFigures,
  floatingOver,
  phoenixTradeHref,
  printsTo,
  SPOT_BUY,
  spotBuyHref,
} from "@/lib/carry/view";
import { useChain } from "@/lib/client/chain";
import { useMarket } from "@/lib/client/funding";
import { useVenues } from "@/lib/client/venues";
import { explainCode } from "@/lib/copy/errors";
import { usdcFloor } from "@/lib/money";
import { dayMonth, hhmm, stamp } from "@/lib/time";
import type { VenuesSnapshot } from "@/lib/venues/model";
import { signedPercent, usdPrice, type LockState } from "@/lib/venues/view";
import styles from "./Carry.module.css";

const CARRY_MARKETS = MARKETS.filter((m) => m.mvp);
/** The ticket's default expiry: the seventh valid one, or the last (components/trade). */
const TICKET_EXPIRY_INDEX = 6;

const annual = (wad: bigint) => `${signedPct(simpleAnnual(wad), 2)}%`;

export function Carry({
  initial,
  initialSymbol,
}: {
  initial: VenuesSnapshot | null;
  initialSymbol: string;
}) {
  const id = useId();
  const [symbol, setSymbol] = useState(initialSymbol);
  const [notionalText, setNotionalText] = useState("10000");
  const [expiryPick, setExpiryPick] = useState<bigint | null>(null);
  const { data: venues } = useVenues(initial);
  const phoenix = useMarket(symbol);
  const { network, snapshot, stale, error, math } = useChain();

  const view = snapshot?.markets.find((m) => m.symbol === symbol) ?? null;
  const market = view?.market ?? null;
  const data = view?.data ?? null;
  const configData = snapshot?.configData ?? null;
  const now = snapshot?.now ?? null;
  const table = venues?.markets.find((m) => m.symbol === symbol) ?? null;

  const expiries = useMemo(
    () => (market !== null && now !== null ? validExpiries(market, now) : []),
    [market, now],
  );
  const expiry =
    expiries.find((e) => e === expiryPick) ??
    expiries[Math.min(TICKET_EXPIRY_INDEX, expiries.length - 1)] ??
    null;
  const notional = parseUsdc(notionalText);
  const isPending = market !== null && now !== null && pending(market, now) > 0;

  // The program's own code (wasm) on the market's account, as the Trade ticket quotes.
  const calc = useMemo(() => {
    if (math !== "ready" || market === null || data === null || now === null) return null;
    const nav = valuation(data, now).nav;
    const sized = market.status === "Live" && configData !== null && !isPending;
    const max = (side: 1 | -1) =>
      sized && expiry !== null
        ? maxOpenNotional(data, configData, { side, expiryBoundary: expiry }, now)
        : null;
    const pool = { nav, maxLong: max(1), maxShort: max(-1) };
    let quote: OpenQuote | null = null;
    let quoteError: string | undefined;
    if (configData !== null && expiry !== null && notional !== null && notional > 0n) {
      try {
        quote = quoteOpen(
          data,
          configData,
          { side: CARRY_SIDE, notional, expiryBoundary: expiry },
          now,
        );
      } catch (e) {
        quoteError =
          e instanceof FundingProgramError
            ? explainCode(e.code).text
            : "No rate can be quoted for this size and expiry.";
      }
    }
    return { pool, quote, quoteError };
  }, [math, market, data, configData, now, expiry, notional, isPending]);

  const mvp = CARRY_MARKETS.some((m) => m.symbol === symbol);
  const spotHref = spotBuyHref(symbol);
  const action: LockState = carryAction(
    symbol,
    {
      mvp,
      network: network?.name ?? null,
      chain: snapshot ? { now: snapshot.now, config: snapshot.config, market } : null,
      stale,
      error,
      math,
      pool: calc?.pool ?? null,
    },
    {
      notional,
      expiry,
      quoted: calc?.quote != null,
      quoteError: calc?.quoteError,
      pending: isPending,
      maxShort: calc?.pool.maxShort ?? null,
    },
  );

  const quote = calc?.quote ?? null;
  const prints = expiry !== null && market !== null ? printsTo(expiry, lastBoundary(market)) : 0;
  const fig =
    quote && notional !== null ? carryFigures(notional, quote.fixedRate, quote.fee, prints) : null;
  const floating =
    phoenix?.ok && notional !== null && notional > 0n
      ? floatingOver(phoenix.recent, phoenix.last.boundary, notional, quote?.fixedRate ?? 0n)
      : null;

  const pick = (s: string) => {
    setSymbol(s);
    setExpiryPick(null);
    setQuery({ market: s });
  };

  return (
    <>
      <PageHeader
        compact
        title="Fixed carry"
        lead="Buy spot, short the Phoenix perp, and lock the perp's funding at a fixed rate to an expiry."
      />

      <div className={styles.pickRow}>
        <div className={styles.picker} role="group" aria-label="Market">
          {CARRY_MARKETS.map((m) => {
            const v = snapshot?.markets.find((x) => x.symbol === m.symbol)?.market ?? null;
            const note =
              snapshot === null
                ? "…"
                : v === null
                  ? "no market"
                  : v.status === "Live"
                    ? "live"
                    : v.status === "Warmup"
                      ? `warm-up ${v.lastK}/${v.params.warmupPrints}`
                      : v.status.toLowerCase();
            return (
              <button
                key={m.symbol}
                type="button"
                className={styles.pick}
                aria-pressed={m.symbol === symbol}
                onClick={() => pick(m.symbol)}
              >
                <b>{m.symbol}</b>
                <span>{note}</span>
              </button>
            );
          })}
        </div>
        <span className={styles.netChip}>
          <i aria-hidden="true" />
          {network ? `Test network (${network.name}), test USDC` : "Pre-launch"}
        </span>
      </div>

      <div className={styles.legs12}>
        <section className={styles.leg} aria-labelledby={`${id}-l1`}>
          <h3 id={`${id}-l1`} className={styles.legTitle}>
            <span className={styles.legNo}>1</span> Buy {symbol} spot
          </h3>
          <p className={styles.legText}>
            Hold {symbol} worth the notional. Its price moves are offset by the short perp.
          </p>
          <dl className={styles.legRows}>
            <div>
              <dt>Spot price</dt>
              <dd className="num">
                {table?.spot ? usdPrice(table.spot.usd) : "unavailable"}
                {table?.spot?.change24hPct ? (
                  <span className={styles.dim}>
                    {" "}
                    {signedPercent(table.spot.change24hPct, 2)} in 24 h
                  </span>
                ) : null}
              </dd>
            </div>
            {table?.spot && notional !== null && notional > 0n ? (
              <div>
                <dt>Size</dt>
                <dd className="num">
                  about {(Number(notional) / 1e6 / Number(table.spot.usd)).toFixed(3)} {symbol}
                </dd>
              </div>
            ) : null}
          </dl>
          {spotHref ? (
            <a
              className={styles.legBtn}
              href={spotHref}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="carry-buy-spot"
            >
              Buy {symbol} spot on Jupiter <span aria-hidden="true">↗</span>
            </a>
          ) : null}
          {SPOT_BUY[symbol] ? (
            <span className={styles.dim}>
              Swaps USDC for {SPOT_BUY[symbol]!.token} on Jupiter. You sign it there; PerpFunding
              never holds your spot.
            </span>
          ) : null}
        </section>

        <section className={styles.leg} aria-labelledby={`${id}-l2`}>
          <h3 id={`${id}-l2`} className={styles.legTitle}>
            <span className={styles.legNo}>2</span> Short the {symbol} perp on Phoenix
          </h3>
          <p className={styles.legText}>
            A short receives funding while the print is positive and pays it while negative.
            PerpFunding never touches your Phoenix account: you open this leg there.
          </p>
          <dl className={styles.legRows}>
            <div>
              <dt>
                Funding now <span className={styles.dim}>· Phoenix, external</span>
              </dt>
              <dd>
                {phoenix?.ok ? (
                  <>
                    <Rate wad={BigInt(phoenix.last.wad)} dp={5} />
                    <span className={styles.unit}>/ h</span>{" "}
                    <span className={`${styles.dim} num`}>
                      {annual(BigInt(phoenix.last.wad))} simple annual ·{" "}
                      {hhmm(phoenix.last.boundary)} UTC print
                    </span>
                  </>
                ) : (
                  <span className={styles.dim}>unavailable</span>
                )}
              </dd>
            </div>
            <div>
              <dt>
                Basis <span className={styles.dim}>· CoinGecko, Phoenix perp</span>
              </dt>
              <dd className="num">
                {table?.phoenixMarket?.basisPct != null ? (
                  <>
                    {signedPercent(table.phoenixMarket.basisPct, 4)}
                    <span className={styles.dim}> (index − last) / last</span>
                  </>
                ) : (
                  <span className={styles.dim}>unavailable</span>
                )}
              </dd>
            </div>
          </dl>
          <a
            className={styles.legBtn}
            href={phoenixTradeHref(symbol)}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="carry-short-perp"
          >
            Short {symbol} perp on Phoenix <span aria-hidden="true">↗</span>
          </a>
          <span className={styles.dim}>
            Opens Phoenix&rsquo;s {symbol} market. Short the same notional there.
          </span>
        </section>
      </div>

      <div className={styles.layout}>
        <section className={styles.panel} aria-labelledby={`${id}-in`}>
          <h2 id={`${id}-in`} className={styles.legTitle}>
            <span className={styles.legNo}>3</span> Lock the funding rate
          </h2>
          <p className={styles.legText}>
            The only leg PerpFunding executes: a swap that pays the perp&rsquo;s hourly prints and
            receives one fixed rate to the expiry.
          </p>
          <label className={styles.field}>
            <span className={styles.label}>Notional</span>
            <span className={styles.inputWrap}>
              <input
                inputMode="decimal"
                autoComplete="off"
                value={notionalText}
                onChange={(e) => setNotionalText(e.target.value)}
                aria-invalid={notional === null || notional <= 0n}
              />
              <span className={styles.unit}>USDC</span>
            </span>
            <span className={styles.help}>
              The same size on all three legs: spot bought, perp shorted, swap opened.
            </span>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Expiry</span>
            <select
              className={styles.select}
              value={expiry === null ? "" : expiry.toString()}
              onChange={(e) => setExpiryPick(BigInt(e.target.value))}
              disabled={expiries.length === 0}
            >
              {expiries.length === 0 ? <option value="">No expiry open</option> : null}
              {expiries.map((e) => (
                <option key={e.toString()} value={e.toString()}>
                  {dayMonth(Number(e))} 00:00 UTC · {market ? printsTo(e, lastBoundary(market)) : 0}{" "}
                  prints
                </option>
              ))}
            </select>
            <span className={styles.help}>
              The swap ends at its expiry; the spot and the perp do not.
            </span>
          </label>

          <div className={styles.result} aria-live="polite">
            <span className={styles.resultLabel}>Locked funding, {CARRY_SIDE_NAME} quote</span>
            {fig ? (
              <>
                <span className={styles.resultRate} data-testid="carry-rate">
                  <Rate wad={fig.fixedRate} dp={5} />
                  <span className={styles.unit}>/ h</span>
                </span>
                <span className={styles.resultSub}>
                  <span className="num">{annual(fig.fixedRate)}</span> simple annual (× 8,760), on
                  notional
                </span>
                <dl className={styles.resultRows}>
                  <div>
                    <dt>To expiry, {fig.prints} prints</dt>
                    <dd>
                      <Amount atoms={fig.gross} />
                    </dd>
                  </div>
                  <div>
                    <dt>Opening fee ({market?.params.openFeeBps ?? "–"} bps)</dt>
                    <dd className="num">−{usdc(fig.fee)} USDC</dd>
                  </div>
                  <div className={styles.total}>
                    <dt>Net of the opening fee</dt>
                    <dd>
                      <Amount atoms={fig.net} />
                    </dd>
                  </div>
                  {fig.netPerHour !== null ? (
                    <div>
                      <dt>Net, per hour and a year</dt>
                      <dd className="num">
                        {signedPct(fig.netPerHour, 5)}% / h · {annual(fig.netPerHour)} simple
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {fig.cost ? (
                  <p className={styles.warn}>
                    The quote is at or below zero: this carry locks a cost, not an income.
                  </p>
                ) : null}
              </>
            ) : (
              <span className={styles.resultSub}>
                {action.kind === "closed"
                  ? `${action.text}${action.sub ? ` · ${action.sub}` : ""}`
                  : math === "error"
                    ? "The program's maths did not load."
                    : "Reading the network…"}
              </span>
            )}
          </div>

          <LockCarry action={action} symbol={symbol} />
        </section>

        <section className={styles.leg} aria-labelledby={`${id}-l3`}>
          <h3 id={`${id}-l3`} className={styles.legTitle}>
            {CARRY_SIDE_NAME} on PerpFunding: the lock in detail
          </h3>
          <p className={styles.legText}>
            Pay each hourly print and receive the fixed rate. The print you pay here is the funding
            leg 2 receives, so the two leave the fixed rate.
          </p>
          <dl className={styles.legRows}>
            <div>
              <dt>Fixed rate you receive</dt>
              <dd>
                {quote ? (
                  <>
                    <Rate wad={quote.fixedRate} dp={5} />
                    <span className={styles.unit}>/ h</span>
                  </>
                ) : (
                  <span className={styles.dim}>no quote</span>
                )}
              </dd>
            </div>
            {quote ? (
              <div>
                <dt>Margin (im) and fee</dt>
                <dd className="num">
                  {usdc(quote.im)} + {usdc(quote.fee)} USDC
                </dd>
              </div>
            ) : null}
            {calc?.pool.maxShort != null ? (
              <div>
                <dt>Pool room, this side and expiry</dt>
                <dd className="num">{usdcFloor(calc.pool.maxShort, 0)} USDC</dd>
              </div>
            ) : null}
          </dl>
        </section>
      </div>

      <section className={styles.panel} aria-labelledby={`${id}-cmp`}>
        <h2 id={`${id}-cmp`} className={styles.panelTitle}>
          Floating over the last 7 days, for comparison
        </h2>
        {floating && phoenix?.ok ? (
          <dl className={styles.compare}>
            <div>
              <dt>A short perp of this size received</dt>
              <dd>
                <Amount atoms={floating.earned} />
              </dd>
              <dd className={styles.dim}>
                {floating.count} applied prints to {stamp(phoenix.last.boundary)}
                {floating.count < floating.hours
                  ? ` (${floating.hours - floating.count} missing)`
                  : ""}
                , Phoenix, external
              </dd>
            </div>
            <div>
              <dt>Mean print</dt>
              <dd>
                {floating.mean !== null ? (
                  <>
                    <Rate wad={floating.mean} dp={5} />
                    <span className={styles.unit}>/ h</span>
                  </>
                ) : (
                  "–"
                )}
              </dd>
              <dd className={`${styles.dim} num`}>
                {floating.mean !== null ? `${annual(floating.mean)} simple annual` : ""}
              </dd>
            </div>
            <div>
              <dt>The fixed rate over the same prints</dt>
              <dd>{quote ? <Amount atoms={floating.fixedSame} /> : "–"}</dd>
              <dd className={styles.dim}>
                Past prints say nothing certain about the next ones; the fixed rate does not move.
              </dd>
            </div>
          </dl>
        ) : (
          <p className={styles.dim}>Phoenix&rsquo;s prints could not be read.</p>
        )}
      </section>

      <section className={styles.panel} aria-labelledby={`${id}-risk`}>
        <h2 id={`${id}-risk`} className={styles.panelTitle}>
          What is fixed, and what is not
        </h2>
        <ul className={styles.risks}>
          <li>
            <strong>Fixed:</strong> the rate leg 3 pays you, on the notional, until the expiry. The
            funding legs sum to it only approximately: each print here is capped at{" "}
            {`±${pct(DEFAULTS.cap, 2)}%`} per hour while Phoenix&rsquo;s own cap is higher, and the
            print uses Phoenix&rsquo;s mark at the moment of sync.
          </li>
          <li>
            <strong>Basis and price.</strong> Spot and perp prices can drift apart. The swap&rsquo;s
            notional is fixed in USDC while the perp&rsquo;s moves with price, so the legs stop
            matching as the price moves; rebalancing costs fees.
          </li>
          <li>
            <strong>The perp can be liquidated.</strong> If the price rises far enough, the short
            perp is liquidated on Phoenix even though the spot gained. Funding stops on that leg
            while the swap still pays the print.
          </li>
          <li>
            <strong>The pool has limits.</strong> A size above what the pool can take, or a market
            that pauses or freezes, blocks or ends the swap; see the market states on Trade.
          </li>
          <li>
            <strong>The yield is on notional, not on capital.</strong> Buying spot, the perp&rsquo;s
            margin, the swap&rsquo;s margin and the spot and Phoenix fees are outside the figure.
          </li>
          <li>
            <strong>A test network.</strong> Leg 3 trades test USDC here; legs 1 and 2 are on
            mainnet venues and are not opened by this page.
          </li>
        </ul>
        <SignLabel />
      </section>

      <Disclosures />
    </>
  );
}

function LockCarry({ action, symbol }: { action: LockState; symbol: string }) {
  if (action.kind === "open") {
    return (
      <div className={styles.lock}>
        <Link href={action.href} className={styles.lockBtn}>
          Lock the carry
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
        <span className={styles.lockSub}>
          Opens the {symbol} ticket with {CARRY_SIDE_NAME}, this notional and expiry. Legs 1 and 2
          are yours to open on their venues.
        </span>
      </div>
    );
  }
  return (
    <div className={styles.lock}>
      <button type="button" className={styles.lockBtn} disabled aria-describedby="carry-why">
        Lock the carry
      </button>
      <span id="carry-why" className={styles.lockSub}>
        {action.kind === "loading" ? (
          "Reading the network…"
        ) : (
          <>
            {action.text}
            {action.sub ? ` · ${action.sub}` : ""}
          </>
        )}
      </span>
    </div>
  );
}
