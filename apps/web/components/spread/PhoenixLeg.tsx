"use client";

import { signedPct, simpleAnnual, usdc } from "@funding/feed-client";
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
import { useMemo } from "react";
import { Amount, Rate } from "@/components/trading/Figures";
import { MARKETS } from "@/config/markets";
import { SIDE_NAME, printsTo, ticketAction, type SwapSide } from "@/lib/carry/view";
import { useChain } from "@/lib/client/chain";
import { explainCode } from "@/lib/copy/errors";
import { usdcFloor } from "@/lib/money";
import { phoenixLegSide, phoenixLock } from "@/lib/spread/lock";
import { dayMonth } from "@/lib/time";
import type { LockState } from "@/lib/venues/view";
import styles from "./Spread.module.css";

/** The ticket's default expiry: the seventh valid one, or the last (as Fixed carry). */
const TICKET_EXPIRY_INDEX = 6;

const perHour = (wad: bigint) => `${signedPct(wad, 5)}% / h`;
const annual = (wad: bigint) => `${signedPct(simpleAnnual(wad), 2)}%`;

/**
 * "Lock the Phoenix leg" (06 §6.5 "Spread markets"; founder decision 2026-12-13, Q145): the
 * existing Phoenix market's real quote for the side the spread's sign gives, and a link that fills
 * the Trade ticket with it, under every gate of "Lock the carry". No spread quote: the other venue's
 * funding stays floating.
 */
export function PhoenixLeg({
  asset,
  d,
  notional,
  other,
}: {
  asset: string;
  /** Phoenix's rate minus the other venue's, WAD per hour: its sign picks the side. */
  d: bigint;
  notional: bigint | null;
  /** The other venue's rate, WAD per hour, and what that figure is ("CoinGecko, settled"). */
  other: { name: string; rateWad: bigint; kind: string } | null;
}) {
  const side = phoenixLegSide(d);
  const { network, snapshot, stale, error, math } = useChain();
  const view = snapshot?.markets.find((x) => x.symbol === asset) ?? null;
  const market = view?.market ?? null;
  const data = view?.data ?? null;
  const configData = snapshot?.configData ?? null;
  const now = snapshot?.now ?? null;
  const expiries = useMemo(
    () => (market !== null && now !== null ? validExpiries(market, now) : []),
    [market, now],
  );
  const expiry = expiries[Math.min(TICKET_EXPIRY_INDEX, expiries.length - 1)] ?? null;
  const isPending = market !== null && now !== null && pending(market, now) > 0;

  // The program's own code (wasm) on the market's account, as Fixed carry quotes.
  const calc = useMemo(() => {
    if (side === null || math !== "ready" || market === null || data === null || now === null) {
      return null;
    }
    const nav = valuation(data, now).nav;
    const sized = market.status === "Live" && configData !== null && !isPending;
    const max = (s: SwapSide) =>
      sized && expiry !== null
        ? maxOpenNotional(data, configData, { side: s, expiryBoundary: expiry }, now)
        : null;
    const pool = { nav, maxLong: max(1), maxShort: max(-1) };
    let quote: OpenQuote | null = null;
    let quoteError: string | undefined;
    if (configData !== null && expiry !== null && notional !== null && notional > 0n) {
      try {
        quote = quoteOpen(data, configData, { side, notional, expiryBoundary: expiry }, now);
      } catch (e) {
        quoteError =
          e instanceof FundingProgramError
            ? explainCode(e.code).text
            : "No rate can be quoted for this size and expiry.";
      }
    }
    return { pool, quote, quoteError };
  }, [side, math, market, data, configData, now, expiry, notional, isPending]);

  if (side === null) return null;
  const name = SIDE_NAME[side];
  const mvp = MARKETS.some((x) => x.mvp && x.symbol === asset);
  const action: LockState = ticketAction(
    asset,
    side,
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
      max: calc ? (side === 1 ? calc.pool.maxLong : calc.pool.maxShort) : null,
    },
  );
  const quote = calc?.quote ?? null;
  const prints = expiry !== null && market !== null ? printsTo(expiry, lastBoundary(market)) : 0;
  const lock =
    quote && notional !== null
      ? phoenixLock(side, notional, quote.fixedRate, quote.fee, prints, other?.rateWad ?? 0n)
      : null;
  const perp = side === -1 ? "short" : "long";

  return (
    <div className={styles.stepBody}>
      <span className={styles.stepText}>
        {name} on the existing {asset} market {side === -1 ? "pays" : "receives"} Phoenix&rsquo;s
        hourly print and {side === -1 ? "receives" : "pays"} a fixed rate, so with the {perp}{" "}
        Phoenix perp the Phoenix funding becomes fixed. {other?.name ?? "The other venue"}&rsquo;s
        funding stays floating. The quote is PerpFunding&rsquo;s own, from the program&rsquo;s code
        on the market&rsquo;s account: the trade, not market data.
      </span>
      {lock && quote ? (
        <dl className={styles.rows}>
          <div>
            <dt>{name} quote, this size</dt>
            <dd>
              <Rate wad={quote.fixedRate} dp={5} />
              <span className={styles.unit}>/ h</span>
            </dd>
          </div>
          <div>
            <dt>Phoenix&rsquo;s funding is locked at</dt>
            <dd className="num">
              {perHour(lock.lockedRate)} ({annual(lock.lockedRate)} simple annual),{" "}
              {lock.lockedRate >= 0n ? "received" : "paid"}
            </dd>
          </div>
          <div>
            <dt>
              To {expiry !== null ? `${dayMonth(Number(expiry))} 00:00 UTC` : "expiry"}, {prints}{" "}
              prints, net of the {usdc(quote.fee)} USDC opening fee
            </dt>
            <dd>
              <Amount atoms={lock.figures.net} />
            </dd>
          </div>
          {lock.figures.netPerHour !== null ? (
            <div>
              <dt>Net of the fee, per hour and a year</dt>
              <dd className="num">
                {perHour(lock.figures.netPerHour)} · {annual(lock.figures.netPerHour)} simple
              </dd>
            </div>
          ) : null}
          {other !== null ? (
            <>
              <div>
                <dt>
                  You still {lock.residualRate >= 0n ? "receive" : "pay"} {other.name}&rsquo;s
                  funding, now ({other.kind})
                </dt>
                <dd className="num">{perHour(lock.residualRate)}, floating</dd>
              </div>
              <div className={styles.total}>
                <dt>The two together at {other.name}&rsquo;s current rate (indicative)</dt>
                <dd className="num">
                  {perHour(lock.combinedRate)} · {annual(lock.combinedRate)} simple
                </dd>
              </div>
            </>
          ) : null}
          <div>
            <dt>Margin (im) and fee</dt>
            <dd className="num">
              {usdc(quote.im)} + {usdc(quote.fee)} USDC
            </dd>
          </div>
        </dl>
      ) : null}
      <div className={styles.lock}>
        {action.kind === "open" ? (
          <Link href={action.href} className={styles.lockBtn} data-testid="lock-phoenix-leg">
            Lock the Phoenix leg
          </Link>
        ) : (
          <button
            type="button"
            className={styles.lockBtn}
            disabled
            aria-describedby="phoenix-leg-why"
            data-testid="lock-phoenix-leg"
          >
            Lock the Phoenix leg
          </button>
        )}
        <span id="phoenix-leg-why" className={styles.help}>
          {action.kind === "open"
            ? `Opens the ${asset} ticket with ${name}, this notional and the default expiry. You sign there.`
            : action.kind === "loading"
              ? "Reading the network…"
              : `${action.text}${action.sub ? ` · ${action.sub}` : ""}`}
          {calc?.pool && (side === 1 ? calc.pool.maxLong : calc.pool.maxShort) != null
            ? ` · pool room ${usdcFloor((side === 1 ? calc.pool.maxLong : calc.pool.maxShort)!, 0)} USDC`
            : ""}
        </span>
        <span className={styles.help}>
          {network ? `Test network (${network.name}): the swap uses test USDC.` : "Pre-launch."}
        </span>
      </div>
    </div>
  );
}
