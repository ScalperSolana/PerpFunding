"use client";

import {
  associatedTokenAddress,
  FundingProgramError,
  lastBoundary,
  limitRate,
  marketAccounts,
  maxOpenNotional,
  openChecks,
  pending,
  positionAddress,
  quoteOpen,
  validExpiries,
  WAD,
  type Market,
  type OpenCheck,
  type OpenQuote,
} from "@funding/sdk";
import { parseUsdc, signedPct, simpleAnnual, usdc } from "@funding/feed-client";
import type { Address } from "@solana/kit";
import type { UiWalletAccount } from "@wallet-standard/react";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { PrintChart } from "@/components/charts/PrintChart";
import { useFlash } from "@/components/motion/useFlash";
import { PoolShares, TxLine } from "@/components/pool/PoolLive";
import { PositionsTable } from "@/components/positions/PositionsTable";
import { AnnualInline, Rate, plusMinus } from "@/components/trading/Figures";
import styles from "@/components/trading/Trading.module.css";
import { Disclosures } from "@/components/ui/Disclosures";
import { FeedBadge } from "@/components/ui/FeedBadge";
import { SignLabel } from "@/components/ui/SignLabel";
import { ChainGate } from "@/components/wallet/ChainGate";
import { ConnectWallet } from "@/components/wallet/ConnectWallet";
import { useBalances } from "@/lib/client/balances";
import { useChain, type MarketView } from "@/lib/client/chain";
import { readPermit, useWalletPermit } from "@/lib/client/permit";
import { PHASE_TEXT, useTx } from "@/lib/client/useTx";
import { useWallet } from "@/lib/client/wallet";
import { explainCode } from "@/lib/copy/errors";
import { usdcFloor } from "@/lib/money";
import { marketGates, type Gate } from "@/lib/marketGate";
import { buildOpen, gateBits, permitWait, quoteBits, type PermitRead } from "@/lib/permit";
import { dayMonth, duration, hhmm, stamp } from "@/lib/time";
import own from "./TradeLive.module.css";

type Side = 1 | -1;

const SIDES: { side: Side; name: string; plain: string }[] = [
  {
    side: 1,
    name: "Long Floating",
    plain:
      "You receive the hourly print and pay the fixed rate. You gain when prints are above it.",
  },
  {
    side: -1,
    name: "Short Floating",
    plain:
      "You pay the hourly print and receive the fixed rate. You gain when prints are below it.",
  },
];

/** Plain words for the open checks of 03 §3.6 that fail on the stored state. */
const CHECK_TEXT: Record<OpenCheck["name"], string> = {
  MarketOpen: "The market is open to new positions",
  Fresh: "The feed is fresh (no print pending)",
  ExpectedPrint: "The quote is on the latest print",
  Expiry: "The expiry is valid",
  Notional: "The size is within the market's limits",
  SeriesSlot: "The expiry's series has room",
  Quote: "The fixed rate is within the cap",
  Fee: "The fee is within your limit",
  Margin: "The margin covers the initial margin",
  Pool: "The pool can take the position",
  Permit: "Your wallet may trade this market",
};

/** A rate as shown with `dp` decimals of a percent: what a flash compares, so a move below the
 * shown precision is not marked (1e18 WAD = 100%, so a percent decimal is 1e(16 − dp) WAD). */
const asShown = (wad: bigint, dp = 5) => {
  const d = 10n ** BigInt(16 - dp);
  return (wad >= 0n ? wad + d / 2n : wad - d / 2n) / d;
};

const pnlPerPrint = (side: Side, notional: bigint, print: bigint, fixed: bigint) =>
  (BigInt(side) * notional * (print - fixed)) / WAD;

/** The simple annual figure of an hourly rate, small, for a second line under it. */
function AnnualSub({ wad }: { wad: bigint }) {
  return (
    <span className={own.annual}>
      <span className="num">{signedPct(simpleAnnual(wad), 2)}%</span> simple annual
    </span>
  );
}

/**
 * The trade terminal on a test network (plan/P6-live.md task 7, research/p6-redesign.md): the
 * market strip; the applied prints and the curve as tabs, with the account panel under them;
 * the ticket, with everything 06 §6.5 shows before signing, on the right. Quotes are the
 * program's own code on the `Market` account at the cluster's clock.
 *
 * `initialNotional` (USDC text) and `initialExpiry` (a boundary, unix seconds) come from a link
 * from Hedge or Curve; an expiry the market does not offer falls back to the default.
 */
export function TradeLive({
  initialSymbol,
  initialSide,
  initialNotional = "1000",
  initialExpiry = null,
}: {
  initialSymbol: string;
  initialSide: Side;
  initialNotional?: string;
  initialExpiry?: number | null;
}) {
  const { network, snapshot, math, error } = useChain();
  const live = snapshot?.markets.filter((m) => m.market !== null) ?? [];
  const [symbol, setSymbol] = useState(initialSymbol);
  const view = live.find((m) => m.symbol === symbol) ?? live[0] ?? null;
  const { account } = useWallet();
  const permit = useWalletPermit(account?.address ?? null, view);

  if (math === "error") {
    return (
      <p className={styles.error}>The program&rsquo;s maths could not load. Reload the page.</p>
    );
  }
  if (!snapshot || math !== "ready") {
    return (
      <TradeSkeleton note={error ? `Reading the network: ${error}` : "Reading the network…"} />
    );
  }
  if (!view || !snapshot.configData) {
    return <p className={styles.muted}>No market exists on this network yet.</p>;
  }
  const gates = snapshot.config
    ? marketGates(view.market!, snapshot.config, snapshot.now, gateBits(permit))
    : null;
  return (
    <div className={own.page}>
      <MarketStrip
        markets={live}
        view={view}
        now={snapshot.now}
        onPick={setSymbol}
        networkName={network?.name ?? "test"}
      />
      {gates?.banner ? (
        <p className={own.banner} role="status">
          {gates.banner}
        </p>
      ) : null}
      <Terminal
        key={view.symbol}
        view={view}
        now={snapshot.now}
        config={snapshot.configData}
        initialSide={initialSide}
        // The link's notional and expiry are for the market it named, not one picked after.
        initialNotional={view.symbol === initialSymbol ? initialNotional : "1000"}
        initialExpiry={view.symbol === initialSymbol ? initialExpiry : null}
        openGate={gates?.open ?? null}
        permit={permit}
      />
    </div>
  );
}

function MarketStrip({
  markets,
  view,
  now,
  onPick,
  networkName,
}: {
  markets: MarketView[];
  view: MarketView;
  now: bigint;
  onPick: (s: string) => void;
  networkName: string;
}) {
  const { stale } = useChain();
  const m = view.market!;
  const last = Number(lastBoundary(m));
  const latest = m.ring[(m.ringPos + m.ring.length - 1) % m.ring.length] ?? 0n;
  const room = m.params.maxOi > m.grossOi ? m.params.maxOi - m.grossOi : 0n;
  const latestRef = useFlash(m.lastK > 0 ? asShown(latest) : null, view.symbol);
  const anchorRef = useFlash(asShown(m.anchor), view.symbol);
  const into = Math.min(3600, Math.max(0, Number(now) - last));
  return (
    <div className={own.strip}>
      <div className={own.pick} role="tablist" aria-label="Market">
        {markets.map((x) => (
          <button
            key={x.symbol}
            type="button"
            role="tab"
            aria-selected={x.symbol === view.symbol}
            className={own.pickItem}
            onClick={() => onPick(x.symbol)}
          >
            <b>{x.symbol}</b>
            <span>-PERP</span>
          </button>
        ))}
      </div>
      <dl className={own.stats}>
        <div>
          <dt>Feed</dt>
          <dd>
            <FeedBadge state={{ kind: "live", market: m, now, stale }} />
          </dd>
        </div>
        <div className={own.keyStat}>
          <dt>Last print, {hhmm(last)} UTC</dt>
          <dd>
            {m.lastK > 0 ? (
              <>
                <span ref={latestRef} className={own.flashBox}>
                  <Rate wad={latest} dp={5} />
                </span>
                <AnnualSub wad={latest} />
              </>
            ) : (
              <span className={own.none}>none yet</span>
            )}
          </dd>
        </div>
        <div>
          <dt title="The rate the curve is centred on: it moves toward the mean of the last 24 prints by at most a set step per print.">
            Anchor
          </dt>
          <dd>
            <span ref={anchorRef} className={own.flashBox}>
              <Rate wad={m.anchor} dp={5} />
            </span>
            <AnnualSub wad={m.anchor} />
          </dd>
        </div>
        <div>
          <dt>Next print</dt>
          <dd className={own.next}>
            <span className="num">{duration(last + 3600 - Number(now))}</span>
            <span className={own.hourBar} aria-hidden="true">
              <i style={{ transform: `scaleX(${into / 3600})` }} />
            </span>
          </dd>
        </div>
        <div>
          <dt>Capacity left</dt>
          <dd className="num">{usdc(room, 0)} USDC</dd>
        </div>
      </dl>
      <span
        className={own.netChip}
        title={`Test network (${networkName}): quotes are live from the program on this network, traded with test USDC.${networkName === "localnet" ? " Prints are synthetic." : " Prints are Phoenix mainnet's, relayed."}`}
      >
        <i aria-hidden="true" />
        Test network
      </span>
    </div>
  );
}

function Terminal({
  view,
  now,
  config,
  initialSide,
  initialNotional,
  initialExpiry,
  openGate,
  permit,
}: {
  view: MarketView;
  now: bigint;
  config: Uint8Array;
  initialSide: Side;
  initialNotional: string;
  initialExpiry: number | null;
  openGate: Gate;
  permit: PermitRead;
}) {
  const m = view.market!;
  const data = view.data!;
  const id = useId();
  const expiries = useMemo(() => validExpiries(m, now), [m, now]);
  const [side, setSide] = useState<Side>(initialSide);
  const [notionalText, setNotionalText] = useState(initialNotional);
  const [expiryPick, setExpiryPick] = useState<bigint | null>(
    initialExpiry !== null ? BigInt(initialExpiry) : null,
  );
  const [marginText, setMarginText] = useState("");
  const [tab, setTab] = useState<"prints" | "curve">("prints");
  const expiry =
    expiries.find((e) => e === expiryPick) ?? expiries[Math.min(6, expiries.length - 1)] ?? null;
  const notional = parseUsdc(notionalText);
  const margin = marginText === "" ? null : parseUsdc(marginText);
  const bits = quoteBits(permit).permit;

  const result = useMemo(() => {
    if (expiry === null || notional === null || notional <= 0n) return null;
    const args = {
      side,
      notional,
      expiryBoundary: expiry,
      ...(margin !== null ? { margin } : {}),
      // The wallet's permit bits, so check 11 is the wallet's (03 §3.6).
      ...(bits !== undefined ? { permit: bits } : {}),
    };
    const checks = openChecks(data, config, args, now);
    let quote: OpenQuote | null = null;
    let quoteError: string | null = null;
    try {
      quote = quoteOpen(data, config, args, now);
    } catch (e) {
      quoteError =
        e instanceof FundingProgramError
          ? explainCode(e.code).text
          : "No rate can be quoted for this ticket.";
    }
    return { checks, quote, quoteError };
  }, [data, config, side, notional, expiry, margin, now, bits]);

  const max = useMemo(
    () =>
      expiry === null ? 0n : maxOpenNotional(data, config, { side, expiryBoundary: expiry }, now),
    [data, config, side, expiry, now],
  );
  const prints = expiry === null ? 0 : Number((expiry - lastBoundary(m)) / 3600n);

  // The phone's sticky review bar shows while the quote and the Open button are off screen.
  const reviewRef = useRef<HTMLDivElement>(null);
  const [reviewVisible, setReviewVisible] = useState(false);
  useEffect(() => {
    const el = reviewRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setReviewVisible(!!e?.isIntersecting), {
      threshold: 0.15,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div className={own.terminal}>
      <section className={own.chartPanel} aria-label="Market detail">
        <div className={own.panelTabs} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "prints"}
            className={own.tab}
            onClick={() => setTab("prints")}
          >
            Applied prints
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "curve"}
            className={own.tab}
            onClick={() => setTab("curve")}
          >
            Curve
          </button>
        </div>
        <div className={own.panelBody}>
          {tab === "prints" ? (
            <Prints m={m} fixed={result?.quote?.fixedRate ?? null} />
          ) : (
            <CurveTab
              data={data}
              config={config}
              expiries={expiries}
              now={now}
              notional={notional ?? 1_000_000_000n}
              selected={expiry}
              pick={(e) => setExpiryPick(e)}
            />
          )}
        </div>
      </section>

      <AccountPanel view={view} />

      <form className={own.ticket} onSubmit={(e) => e.preventDefault()} aria-labelledby={`${id}-t`}>
        <div className={own.ticketHead}>
          <h2 id={`${id}-t`} className={own.ticketTitle}>
            Open a position
          </h2>
          <span className={own.ticketMarket}>{view.symbol}-PERP</span>
        </div>
        <fieldset className={own.field}>
          <legend className="sr-only">Side</legend>
          <div className={own.sides}>
            {SIDES.map((s) => (
              <label key={s.name} data-side={s.side === 1 ? "long" : "short"}>
                <input
                  type="radio"
                  name={`${id}-side`}
                  checked={side === s.side}
                  onChange={() => setSide(s.side)}
                />
                <span>
                  <i aria-hidden="true" />
                  {s.name}
                </span>
              </label>
            ))}
          </div>
          <p key={side} className={`${own.help} ${own.swap}`}>
            {SIDES.find((s) => s.side === side)?.plain}
          </p>
        </fieldset>

        <div className={own.field}>
          <div className={own.labelRow}>
            <label className={own.label} htmlFor={`${id}-n`}>
              Notional
            </label>
            <button
              type="button"
              className={own.maxBtn}
              title="The largest size that passes every check now"
              onClick={() => setNotionalText(usdcFloor(max, 2).replace(/,/g, ""))}
            >
              Max <span className="num">{usdcFloor(max, 0)}</span>
            </button>
          </div>
          <div className={styles.inputWrap}>
            <input
              id={`${id}-n`}
              inputMode="decimal"
              autoComplete="off"
              value={notionalText}
              onChange={(e) => setNotionalText(e.target.value)}
            />
            <span className={styles.unit}>USDC</span>
          </div>
          <p className={own.help}>
            {usdc(m.params.minNotional, 0)} to {usdc(m.params.maxNotional, 0)} USDC
          </p>
        </div>

        <div className={own.fieldRow}>
          <div className={own.field}>
            <label className={own.label} htmlFor={`${id}-e`}>
              Expiry, 00:00 UTC
            </label>
            <select
              id={`${id}-e`}
              className={styles.select}
              value={expiry?.toString() ?? ""}
              onChange={(e) => setExpiryPick(BigInt(e.target.value))}
            >
              {expiries.map((e) => (
                <option key={e.toString()} value={e.toString()}>
                  {dayMonth(Number(e))} · {Number((e - lastBoundary(m)) / 3600n)} prints
                </option>
              ))}
            </select>
          </div>

          <div className={own.field}>
            <label className={own.label} htmlFor={`${id}-m`}>
              Margin
            </label>
            <div className={styles.inputWrap}>
              <input
                id={`${id}-m`}
                inputMode="decimal"
                autoComplete="off"
                placeholder={result?.quote ? usdc(result.quote.im) : ""}
                value={marginText}
                onChange={(e) => setMarginText(e.target.value)}
                aria-describedby={`${id}-mh`}
              />
              <span className={styles.unit}>USDC</span>
            </div>
          </div>
        </div>
        <p id={`${id}-mh`} className={own.help}>
          Margin defaults to the initial margin. You can post more, not less.
        </p>

        <div id={`${id}-review`} ref={reviewRef} className={own.review}>
          {result?.quote ? (
            <QuoteBlock
              m={m}
              side={side}
              notional={notional!}
              quote={result.quote}
              prints={prints}
              ticket={`${view.symbol}:${expiry}:${marginText}`}
            />
          ) : result?.quoteError ? (
            <p className={styles.error}>{result.quoteError}</p>
          ) : null}

          {result ? <Checks checks={result.checks} /> : null}

          <OpenButton
            view={view}
            now={now}
            side={side}
            notional={notional}
            expiry={expiry}
            margin={margin}
            quote={result?.quote ?? null}
            ok={!!result && result.checks.every((c) => c.pass)}
            gate={openGate}
            permit={permit}
          />
        </div>
      </form>
      <div className={own.disc}>
        <Disclosures />
      </div>
      <ReviewSheet
        hidden={reviewVisible}
        side={side}
        notional={notional}
        expiry={expiry}
        quote={result?.quote ?? null}
        margin={margin}
        onReview={() =>
          document
            .getElementById(`${id}-review`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" })
        }
      />
    </div>
  );
}

/**
 * The market's applied prints (the `Market` ring of effective rates, 04 §4.4) as diverging
 * bars, with the ticket's fixed rate as a solid line and the anchor dashed: what a position at
 * this rate would have earned or paid, print by print.
 */
function Prints({ m, fixed }: { m: Market; fixed: bigint | null }) {
  const n = m.ring.length;
  const rows = Array.from({ length: n }, (_, i) => m.ring[(m.ringPos + i) % n]!);
  const last = Number(lastBoundary(m));
  const cap = m.params.cap;
  // `slice(-0)` would be the whole ring: no print is applied during warm-up.
  const shown = m.lastK === 0 ? [] : rows.slice(-Math.min(n, m.lastK));
  const prints = shown.map((wad, i) => ({ boundary: last - 3600 * (shown.length - 1 - i), wad }));
  const lines = [
    ...(fixed !== null
      ? [{ key: "fixed", wad: fixed, label: "Your fixed rate", kind: "fixed" as const }]
      : []),
    { key: "anchor", wad: m.anchor, label: "Anchor", kind: "ref" as const },
  ];
  return (
    <div className={own.prints}>
      {prints.length === 0 ? (
        <p className={own.emptyChart}>No print has been applied yet: the market is in warm-up.</p>
      ) : (
        <PrintChart
          prints={prints}
          from={prints[0]!.boundary}
          to={last}
          cap={cap}
          label={`The last ${prints.length} applied prints, oldest first, with the fixed rate and the anchor`}
          series="Applied print"
          capMode="applied"
          capToggle={false}
          lines={lines}
          height={{ desktop: 240, phone: 190 }}
        />
      )}
      <div className={own.statsLine}>
        <span>
          <b className="num">{m.lastK}</b> prints applied
        </span>
        <span>
          last <b className="num">{stamp(last)}</b>
        </span>
        <span>
          index <Rate wad={m.index} dp={5} />
        </span>
        <SignLabel />
      </div>
    </div>
  );
}

/** Trade's account panel: the wallet's positions and pool shares in this market. */
function AccountPanel({ view }: { view: MarketView }) {
  const { account } = useWallet();
  const [tab, setTab] = useState<"positions" | "pool">("positions");
  return (
    <section className={own.accountPanel} aria-label={`Your ${view.symbol}-PERP positions`}>
      <div className={own.panelTabs}>
        <div className={own.tabRow} role="tablist" aria-label="Account">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "positions"}
            className={own.tab}
            onClick={() => setTab("positions")}
          >
            Positions
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "pool"}
            className={own.tab}
            onClick={() => setTab("pool")}
          >
            Pool shares
          </button>
        </div>
        {account ? <WalletLine address={account.address} /> : null}
      </div>
      <div className={own.panelBody}>
        {!account ? (
          <div className={own.accEmpty}>
            <p>Connect a wallet to see your positions and pool shares in this market.</p>
            <ConnectWallet align="start" />
          </div>
        ) : (
          <ChainGate account={account}>
            {tab === "positions" ? (
              <PositionsTable
                account={account}
                market={view}
                empty={
                  <div className={own.accEmpty}>
                    <p>No position in {view.symbol}-PERP.</p>
                    <span>Open one with the ticket.</span>
                  </div>
                }
              />
            ) : (
              <PoolShares account={account} view={view} />
            )}
          </ChainGate>
        )}
      </div>
    </section>
  );
}

function WalletLine({ address }: { address: string }) {
  const { balances } = useBalances(address);
  if (!balances) return null;
  return (
    <span className={own.walletLine}>
      Wallet <b className="num">{usdc(balances.usdcAtoms ?? 0n)}</b> test USDC
    </span>
  );
}

/** Phones: the ticket's summary and a Review button pinned above the tab bar. */
function ReviewSheet({
  hidden,
  side,
  notional,
  expiry,
  quote,
  margin,
  onReview,
}: {
  hidden: boolean;
  side: Side;
  notional: bigint | null;
  expiry: bigint | null;
  quote: OpenQuote | null;
  margin: bigint | null;
  onReview: () => void;
}) {
  return (
    <div className={own.sheet} data-hidden={hidden ? "" : undefined} aria-hidden={hidden}>
      <div className={own.sheetSum}>
        <span className={own.sheetMain}>
          {side === 1 ? "Long" : "Short"} {notional !== null ? usdc(notional, 0) : "?"} USDC
          {expiry !== null ? ` · ${dayMonth(Number(expiry))}` : ""}
        </span>
        {quote ? (
          <>
            <span className={own.sheetSub}>
              <Rate wad={quote.fixedRate} dp={5} /> per hour
            </span>
            <span className={own.sheetSub}>
              <span className="num">{signedPct(simpleAnnual(quote.fixedRate), 2)}%</span> simple
              annual · pay {usdc((margin ?? quote.im) + quote.fee)}
            </span>
          </>
        ) : (
          <span className={own.sheetSub}>No quote for this ticket</span>
        )}
      </div>
      <button
        type="button"
        className={styles.primary}
        onClick={onReview}
        tabIndex={hidden ? -1 : 0}
      >
        Review
      </button>
    </div>
  );
}

function CurveTab({
  data,
  config,
  expiries,
  now,
  notional,
  selected,
  pick,
}: {
  data: Uint8Array;
  config: Uint8Array;
  expiries: bigint[];
  now: bigint;
  notional: bigint;
  /** The ticket's expiry: its row is marked. */
  selected: bigint | null;
  pick: (e: bigint) => void;
}) {
  const rows = useMemo(
    () =>
      expiries.map((e) => {
        const q = (side: Side) => {
          try {
            return quoteOpen(data, config, { side, notional, expiryBoundary: e }, now).fixedRate;
          } catch {
            return null;
          }
        };
        return { e, long: q(1), short: q(-1) };
      }),
    [data, config, expiries, now, notional],
  );
  return (
    <div className={own.curve}>
      <div className={own.curveHead}>
        <span>
          Live quotes at <span className="num">{usdc(notional, 0)}</span> USDC, per hour
        </span>
        <SignLabel />
      </div>
      <div className={styles.tableWrap}>
        <table className={own.curveTable}>
          <thead>
            <tr>
              <th scope="col">Expiry</th>
              <th scope="col">Long pays</th>
              <th scope="col">Short receives</th>
              <th scope="col">
                <span className="sr-only">Use</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.e.toString()}
                data-selected={r.e === selected ? "" : undefined}
                aria-current={r.e === selected ? "true" : undefined}
              >
                <td className="num">{dayMonth(Number(r.e))}</td>
                <td>
                  {r.long !== null ? (
                    <>
                      <Rate wad={r.long} dp={5} />
                      <AnnualSub wad={r.long} />
                    </>
                  ) : (
                    "n/a"
                  )}
                </td>
                <td>
                  {r.short !== null ? (
                    <>
                      <Rate wad={r.short} dp={5} />
                      <AnnualSub wad={r.short} />
                    </>
                  ) : (
                    "n/a"
                  )}
                </td>
                <td>
                  <button type="button" className={own.useBtn} onClick={() => pick(r.e)}>
                    Use
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function QuoteBlock({
  m,
  side,
  notional,
  quote,
  prints,
  ticket,
}: {
  m: Market;
  side: Side;
  notional: bigint;
  quote: OpenQuote;
  prints: number;
  /** The ticket's other inputs: a quote for different inputs is not a move. */
  ticket: string;
}) {
  const cap = m.params.cap;
  const scen: { label: string; print: bigint }[] = [
    { label: `Print at −cap`, print: -cap },
    { label: "Print of 0", print: 0n },
    { label: "Print at the fixed rate", print: quote.fixedRate },
    { label: `Print at +cap`, print: cap },
  ];
  // Only a requote on new network state flashes; a different ticket is a different quote.
  const rateRef = useFlash<HTMLDivElement>(
    asShown(quote.fixedRate),
    `${side}:${notional}:${ticket}`,
  );
  const pnl = scen.map((s) => pnlPerPrint(side, notional, s.print, quote.fixedRate));
  const most = pnl.reduce((a, v) => (v < 0n ? (-v > a ? -v : a) : v > a ? v : a), 0n);
  return (
    <div className={own.quote}>
      <div className={own.rate}>
        <span className={own.label}>Fixed rate, {side === 1 ? "you pay" : "you receive"}</span>
        <div ref={rateRef} className={own.bigWrap}>
          <span className={own.big}>
            <Rate wad={quote.fixedRate} dp={5} />
          </span>
        </div>
        <span className={own.rateSub}>
          per hour
          <AnnualInline wad={quote.fixedRate} />
        </span>
      </div>
      <dl className={own.rows}>
        <div>
          <dt>Fee ({m.params.openFeeBps} bps)</dt>
          <dd className="num">{usdc(quote.fee)} USDC</dd>
        </div>
        <div>
          <dt>Initial / maintenance margin</dt>
          <dd className="num">
            {usdc(quote.im)} / {usdc(quote.mm)} USDC
          </dd>
        </div>
        <div>
          <dt>Prints to expiry</dt>
          <dd className="num">{prints}</dd>
        </div>
        <div>
          <dt>Bound on any print (cap)</dt>
          <dd className="num">{plusMinus(cap)} per hour</dd>
        </div>
      </dl>
      <table className={own.scen}>
        <caption>Your PnL for one print, before fees</caption>
        <tbody>
          {scen.map((s, i) => {
            const v = pnl[i]!;
            // The bar's length is the amount against the largest of the four; the figure beside
            // it carries the sign in text, so the colour is never the only cue.
            const w = most === 0n ? 0 : Number(((v < 0n ? -v : v) * 1000n) / most) / 10;
            return (
              <tr key={s.label}>
                <th scope="row">{s.label}</th>
                <td className={own.scenBar} aria-hidden="true">
                  <span data-sign={v > 0n ? "up" : v < 0n ? "down" : undefined}>
                    <i style={{ width: `${w / 2}%` }} />
                  </span>
                </td>
                <td className="num">{usdc(v, 4, true)} USDC</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={own.callout}>
        <strong>Worst case: you can lose the margin you post.</strong> This position earns the print
        of the hour in progress. An early close is priced at the current quote for the remaining
        hours, less the close fee.
      </p>
    </div>
  );
}

function Checks({ checks }: { checks: OpenCheck[] }) {
  const failing = checks.filter((c) => !c.pass);
  if (failing.length === 0) {
    return (
      <p className={own.allPass}>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path
            d="M2.5 6.2 5 8.6l4.5-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Every check of the program passes now.
      </p>
    );
  }
  return (
    <ul className={own.checks} aria-label="Checks that fail now">
      {failing.map((c) => (
        <li key={c.id}>
          <span aria-hidden="true">✕</span> {CHECK_TEXT[c.name]}
        </li>
      ))}
    </ul>
  );
}

function OpenButton(props: {
  view: MarketView;
  now: bigint;
  side: Side;
  notional: bigint | null;
  expiry: bigint | null;
  margin: bigint | null;
  quote: OpenQuote | null;
  ok: boolean;
  gate: Gate;
  permit: PermitRead;
}) {
  const { account } = useWallet();
  if (!account) {
    return (
      <div className={own.connect}>
        <ConnectWallet align="start" />
        <p className={own.help}>
          Connect a wallet to open. On a test network, the test wallet works in this browser.
        </p>
      </div>
    );
  }
  return (
    <ChainGate account={account}>
      <Signer {...props} account={account} />
    </ChainGate>
  );
}

function Signer({
  account,
  view,
  now,
  side,
  notional,
  expiry,
  margin,
  quote,
  ok,
  gate,
  permit,
}: Parameters<typeof OpenButton>[0] & { account: UiWalletAccount }) {
  const { network, rpc, stale } = useChain();
  const tx = useTx(account);
  const { balances } = useBalances(account.address);
  const m = view.market!;
  const cost = quote ? (margin ?? quote.im) + quote.fee : null;
  const short = cost !== null && balances !== null && (balances.usdcAtoms ?? 0n) < cost;
  const wait = permitWait(permit, "open");

  const open = () =>
    tx.run(
      async () => {
        if (!network || !rpc || !quote || notional === null || expiry === null) {
          throw new Error("nothing to send");
        }
        const owner = account.address as Address;
        const accounts = await marketAccounts(network, view.address, m.phoenixMarket);
        // 06 §6.5: a random u64 nonce; another if that position already exists.
        let nonce = 0n;
        for (let i = 0; i < 8; i++) {
          const r = crypto.getRandomValues(new BigUint64Array(1))[0]!;
          const at = await positionAddress(network.programId, view.address, owner, r);
          const exists =
            (await rpc.getAccountInfo(at, { encoding: "base64" }).send()).value !== null;
          if (!exists) {
            nonce = r;
            break;
          }
        }
        // The permit as read now: passed only when it exists (09 §9.2 `[permit]`).
        const p = permit.needed
          ? await readPermit(rpc, network.programId, view.address, owner)
          : null;
        return {
          pending: pending(m, now),
          instructions: [
            await buildOpen(accounts, m, p && { address: p.address, exists: p.bits !== null }, {
              owner,
              ownerUsdc: await associatedTokenAddress(owner, network.usdcMint),
              side,
              notional,
              expiryBoundary: expiry,
              margin: margin ?? quote.im,
              limitRate: limitRate(side, quote.fixedRate),
              maxFee: quote.fee,
              expectedK: quote.expectedK,
              nonce,
            }),
          ],
        };
      },
      `Open ${side === 1 ? "Long" : "Short"} ${view.symbol}-PERP`,
    );

  return (
    <>
      {cost !== null ? (
        <dl className={own.pay}>
          <div>
            <dt>You pay now</dt>
            <dd className="num">{usdc(cost)} USDC</dd>
          </div>
          <div className={own.payDetail}>
            <dt>Margin and fee</dt>
            <dd className="num">
              {usdc(margin ?? quote!.im)} + {usdc(quote!.fee)}
            </dd>
          </div>
          {balances ? (
            <div className={own.payDetail}>
              <dt>Wallet</dt>
              <dd className="num">{usdc(balances.usdcAtoms ?? 0n)} test USDC</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {gate !== null && gate !== "held" ? <p className={own.gate}>{gate}</p> : null}
      {gate === null && wait !== null && wait !== "reading" ? (
        <p className={own.gate}>{wait}</p>
      ) : null}
      {short ? (
        <p className={styles.error}>
          Not enough test USDC. <Link href="/app/wallet">Get some from the faucet.</Link>
        </p>
      ) : null}
      <button
        type="button"
        className={`${styles.primary} ${own.openBtn}`}
        disabled={!ok || !quote || short || tx.busy || gate !== null || wait !== null || stale}
        onClick={open}
      >
        {tx.state.kind === "busy"
          ? PHASE_TEXT[tx.state.phase]
          : `Open ${side === 1 ? "Long" : "Short"} Floating`}
      </button>
      {tx.state.kind === "failed" && tx.state.failure.program?.next === "requote" ? (
        <p className={own.help}>The quote has been refreshed above. Check it and open again.</p>
      ) : null}
      <TxLine state={tx.state} />
      {tx.state.kind === "done" ? (
        <p className={own.help}>
          <Link href="/app/positions">See it in Positions</Link>
        </p>
      ) : null}
    </>
  );
}

/** The terminal's shape while the network and the program's maths load: blocks where the
 * figures will be, never a spinner over numbers (design system §1). */
function TradeSkeleton({ note }: { note: string }) {
  const bar = (w: string, h = 14) => (
    <span className="skeleton" style={{ width: w, height: h, display: "block" }} />
  );
  return (
    <div className={own.page} aria-busy="true">
      <div className={own.strip}>
        {bar("160px", 32)}
        <div className={own.skelStats}>
          {["8ch", "14ch", "12ch", "7ch", "10ch"].map((w, i) => (
            <span key={i}>
              {bar("6ch", 10)}
              {bar(w)}
            </span>
          ))}
        </div>
      </div>
      <div className={own.terminal}>
        <section className={own.chartPanel} aria-label="Market detail">
          <div className={own.panelTabs}>{bar("180px", 12)}</div>
          <div className={own.panelBody}>
            <div className={own.skelChart} aria-hidden="true">
              {Array.from({ length: 36 }, (_, i) => (
                <i key={i} style={{ height: `${18 + ((i * 37) % 60)}%` }} />
              ))}
            </div>
            <p className={own.skelNote} role="status">
              {note}
            </p>
          </div>
        </section>
        <section className={own.accountPanel} aria-hidden="true">
          <div className={own.panelTabs}>{bar("140px", 12)}</div>
          <div className={own.panelBody}>{bar("60%")}</div>
        </section>
        <div className={own.ticket} aria-hidden="true">
          {bar("120px", 16)}
          {bar("100%", 36)}
          {bar("100%", 40)}
          {bar("100%", 40)}
          {bar("45%", 28)}
          {bar("100%", 96)}
          {bar("100%", 44)}
        </div>
      </div>
    </div>
  );
}
