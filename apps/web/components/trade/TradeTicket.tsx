"use client";

import {
  hedgeExpiry,
  inputProblems,
  isoDate,
  parseUsdc,
  pct,
  printFromJson,
  signedPct,
  simpleAnnual,
  ticket,
  usdc,
  validExpiries,
  warmupAnchor,
  type AnchorSeed,
  type MarketFundingOk,
  type PnlRow,
  type Side,
  type Ticket,
} from "@funding/feed-client";
import { requirement } from "@funding/quant/fees";
import { DEFAULTS } from "@funding/quant/params";
import { useId, useMemo, useState } from "react";
import { PrintChart, type ChartLine } from "@/components/charts/PrintChart";
import { Amount, AnnualInline, Rate, plusMinus } from "@/components/trading/Figures";
import styles from "@/components/trading/Trading.module.css";
import { Disclosures } from "@/components/ui/Disclosures";
import { FeedBadge } from "@/components/ui/FeedBadge";
import { PrivateModelNotice } from "@/components/ui/PrivateModelNotice";
import { SignLabel } from "@/components/ui/SignLabel";
import { useMarket } from "@/lib/client/funding";
import { useNow } from "@/lib/client/useNow";
import { orPrivate } from "@/lib/privateModel";
import { TRADE_MARKETS } from "./markets";
import { useUsdcBalance } from "@/lib/client/usdc";
import { useWallet } from "@/lib/client/wallet";
import { dayMonth, duration, hhmm, stamp } from "@/lib/time";
import own from "./TradeLive.module.css";
import pre from "./TradeTicket.module.css";

export interface TradeInitial {
  market: string;
  side: Side;
  /** Notional as typed, USDC. */
  notional: string;
  /** A 00:00 UTC boundary asked for by the link, if any. */
  expiry: number | null;
}

const SIDES: { side: Side; name: string; plain: string }[] = [
  {
    side: 1n,
    name: "Long Floating",
    plain:
      "You receive Phoenix's hourly print and pay the fixed rate. You gain when prints are above the fixed rate. It matches the funding a long perp pays.",
  },
  {
    side: -1n,
    name: "Short Floating",
    plain:
      "You pay Phoenix's hourly print and receive the fixed rate. You gain when prints are below the fixed rate. It matches the funding a short perp receives.",
  },
];

/**
 * Trade before launch (06 §6.5 "Screens before deployment"): the terminal's layout, on
 * Phoenix's real prints, with the fixed rate labelled indicative because no pool exists yet.
 */
export function TradeTicket({ initial }: { initial: TradeInitial }) {
  const [market, setMarket] = useState(initial.market);
  const [side, setSide] = useState<Side>(initial.side);
  const [notionalText, setNotionalText] = useState(initial.notional);
  const [expiryPick, setExpiryPick] = useState<number | null>(initial.expiry);
  const [marginText, setMarginText] = useState("");
  const data = useMarket(market);
  const id = useId();
  const calc = useCalc(data?.ok ? data : null, side, notionalText, expiryPick, marginText);

  return (
    <div className={own.page}>
      <Strip market={market} onPick={setMarket} data={data?.ok ? data : null} />
      <div className={own.terminal}>
        <section className={own.chartPanel} aria-labelledby={`${id}-c`}>
          <div className={own.panelTabs}>
            <h2 id={`${id}-c`} className={pre.panelTitle}>
              Phoenix prints, last 7 days
            </h2>
            <span className={pre.source}>Phoenix, external</span>
          </div>
          <div className={own.panelBody}>
            {data?.ok ? <PhoenixPrints data={data} calc={calc} /> : null}
          </div>
        </section>

        <section className={own.accountPanel} aria-label="Before you sign">
          {calc?.t ? (
            <TicketBody
              t={calc.t}
              side={side}
              notional={calc.notional!}
              expiry={calc.expiry}
              latest={data!.ok ? data!.last : null}
            />
          ) : calc && calc.anchor === null ? (
            <PrivateModelNotice path={`/app/trade?market=${market}`} />
          ) : (
            <p className={pre.waiting}>
              Costs, the profit or loss of one hour and the early-close value appear here once the
              ticket has a valid size and an indicative rate.
            </p>
          )}
        </section>

        <form
          className={own.ticket}
          onSubmit={(e) => e.preventDefault()}
          aria-labelledby={`${id}-t`}
        >
          <h2 id={`${id}-t`} className="sr-only">
            Position
          </h2>
          <fieldset className={own.field}>
            <legend className="sr-only">Side</legend>
            <div className={own.sides}>
              {SIDES.map((s) => (
                <label key={s.name} data-side={s.side === 1n ? "long" : "short"}>
                  <input
                    type="radio"
                    name={`${id}-side`}
                    value={s.name}
                    checked={side === s.side}
                    onChange={() => setSide(s.side)}
                  />
                  <span>{s.name}</span>
                </label>
              ))}
            </div>
            <p className={own.help}>{SIDES.find((s) => s.side === side)?.plain}</p>
          </fieldset>

          {data?.ok && calc ? (
            <TicketFields
              data={data}
              calc={calc}
              notionalText={notionalText}
              setNotionalText={setNotionalText}
              setExpiryPick={setExpiryPick}
              marginText={marginText}
              setMarginText={setMarginText}
            />
          ) : (
            <p className={styles.error} role="alert">
              Phoenix&rsquo;s {market} prints could not be read
              {data && !data.ok ? `: ${data.error}` : ""}. The ticket needs them for the expiry list
              and the indicative rate.
            </p>
          )}

          <div className={own.review}>
            {calc ? <QuoteSummary calc={calc} /> : null}
            {data?.ok ? (
              <p className={own.callout}>
                <strong>This position earns the print of the hour in progress.</strong> Opened now,
                it would earn the {hhmm(data.last.boundary + 3600)} UTC print and every print
                through the expiry.
              </p>
            ) : null}
            <button
              type="button"
              className={`${styles.primary} ${own.openBtn}`}
              disabled
              aria-describedby="open-why"
            >
              Opens when the pool launches
            </button>
            <p id="open-why" className={own.help}>
              Nothing is sent. No PerpFunding program or pool is deployed yet, so nothing can be
              signed.
            </p>
          </div>
        </form>
        <div className={own.disc}>
          <Disclosures />
        </div>
      </div>
    </div>
  );
}

/** The market strip before launch: Phoenix's figures, the badge, and the indicative label. */
function Strip({
  market,
  onPick,
  data,
}: {
  market: string;
  onPick: (s: string) => void;
  data: MarketFundingOk | null;
}) {
  const now = useNow();
  const h24 = data?.means.h24.wad ? BigInt(data.means.h24.wad) : null;
  return (
    <div className={own.strip}>
      <div className={own.pick} role="tablist" aria-label="Market">
        {TRADE_MARKETS.map((m) => (
          <button
            key={m.symbol}
            type="button"
            role="tab"
            aria-selected={m.symbol === market}
            className={own.pickItem}
            onClick={() => onPick(m.symbol)}
          >
            {m.symbol}
          </button>
        ))}
      </div>
      <dl className={own.stats}>
        <div>
          <dt>Feed</dt>
          <dd>
            <FeedBadge state={{ kind: "prelaunch" }} />
          </dd>
        </div>
        <div>
          <dt>Phoenix last print{data ? `, ${hhmm(data.last.boundary)} UTC` : ""}</dt>
          <dd>
            {data ? (
              <>
                <Rate wad={BigInt(data.last.wad)} dp={5} />
                <span className={own.annual}>
                  <span className="num">{signedPct(simpleAnnual(BigInt(data.last.wad)), 2)}%</span>{" "}
                  simple annual
                </span>
              </>
            ) : (
              <span className={own.none}>not read</span>
            )}
          </dd>
        </div>
        <div>
          <dt>24 h mean</dt>
          <dd>
            {h24 !== null ? (
              <>
                <Rate wad={h24} dp={5} />
                <span className={own.annual}>
                  <span className="num">{signedPct(simpleAnnual(h24), 2)}%</span> simple annual
                </span>
              </>
            ) : (
              <span className={own.none}>no prints</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Next print</dt>
          <dd className="num">
            {now === null ? "…" : duration(Math.floor(now / 3600) * 3600 + 3600 - now)}
          </dd>
        </div>
      </dl>
      <span
        className={own.netChip}
        title="No pool exists yet: every fixed rate here is what a new pool would quote on Phoenix's real prints."
      >
        Indicative, not a live quote
      </span>
    </div>
  );
}

/** The expiry in effect: the picked one if still valid, else the nearest ≥ 168 prints away. */
function effectiveExpiry(lastBoundary: number, pick: number | null) {
  const list = validExpiries(lastBoundary);
  return list.find((e) => e.boundary === pick) ?? hedgeExpiry(lastBoundary);
}

/** im at the beta defaults (03 §3.6), for the margin field's placeholder. */
const ticketIm = (notional: bigint): bigint => requirement(notional, DEFAULTS.imBps);

interface Calc {
  data: MarketFundingOk;
  expiry: { boundary: number; prints: number };
  notional: bigint | null;
  notionalBad: boolean;
  im: bigint | null;
  marginBad: boolean;
  problems: string[];
  /** Null in the public edition: the pricing model is private. */
  anchor: AnchorSeed | null;
  t: Ticket | null;
}

/** Everything the ticket shows, from the same inputs and functions as before the redesign. */
function useCalc(
  data: MarketFundingOk | null,
  side: Side,
  notionalText: string,
  expiryPick: number | null,
  marginText: string,
): Calc | null {
  const prints = useMemo(() => (data ? data.recent.map(printFromJson) : []), [data]);
  const anchor = useMemo(() => orPrivate(() => warmupAnchor(prints)), [prints]);
  if (!data) return null;
  const last = data.last.boundary;
  const expiry = effectiveExpiry(last, expiryPick);
  const notional = parseUsdc(notionalText);
  const notionalBad = notional === null || inputProblems(notional, expiry.prints).length > 0;
  const im = notional !== null && !notionalBad ? ticketIm(notional) : null;
  const margin = marginText === "" ? null : parseUsdc(marginText);
  const marginBad = marginText !== "" && (margin === null || (im !== null && margin < im));
  const problems =
    notional === null
      ? ["Notional must be a number of USDC."]
      : inputProblems(notional, expiry.prints);
  if (marginText !== "" && margin === null) problems.push("Margin must be a number of USDC.");
  const t =
    problems.length === 0 && notional !== null && anchor?.ok
      ? orPrivate(() =>
          ticket({
            side,
            notional,
            margin,
            tenor: expiry.prints,
            anchor: anchor.anchor,
            latestPrint: BigInt(data.last.wad),
          }),
        )
      : null;
  return { data, expiry, notional, notionalBad, im, marginBad, problems, anchor, t };
}

function PhoenixPrints({ data, calc }: { data: MarketFundingOk; calc: Calc | null }) {
  const prints = useMemo(() => data.recent.map(printFromJson), [data.recent]);
  const last = data.last.boundary;
  const lines: ChartLine[] = [];
  if (calc?.t) {
    lines.push({ key: "fixed", wad: calc.t.quote, label: "Indicative fixed rate", kind: "fixed" });
  }
  if (calc?.anchor?.ok) {
    lines.push({ key: "anchor", wad: calc.anchor.anchor, label: "Anchor", kind: "ref" });
  }
  return (
    <div className={own.prints}>
      <PrintChart
        prints={prints}
        from={last - 167 * 3600}
        to={last}
        cap={DEFAULTS.cap}
        label={`${data.symbol} Phoenix funding per hour, last 7 days, with the indicative fixed rate and the anchor`}
        lines={lines}
        height={{ desktop: 240, phone: 190 }}
      />
      <div className={own.statsLine}>
        <span>
          <b className="num">{prints.length}</b> Phoenix prints
        </span>
        <span>
          last <b className="num">{stamp(last)}</b>
        </span>
        <SignLabel />
      </div>
      {calc?.t && calc.anchor?.ok ? (
        <p className={pre.anchorNote}>
          What a new pool would quote: the protocol&rsquo;s curve (03 §3.5) at its beta parameters
          with no positions yet, around the mean of the last 168 Phoenix prints, each capped at{" "}
          {plusMinus(calc.t.cap)}: <Rate wad={calc.anchor.anchor} /> per hour
          <AnnualInline wad={calc.anchor.anchor} /> ({stamp(calc.anchor.first)} to{" "}
          {stamp(calc.anchor.last)}, Phoenix, external
          {calc.anchor.capped > 0 ? `; ${calc.anchor.capped} capped` : ""}). The rate on a live pool
          also moves with its positions and the anchor.
        </p>
      ) : null}
    </div>
  );
}

function TicketFields(props: {
  data: MarketFundingOk;
  calc: Calc;
  notionalText: string;
  setNotionalText: (s: string) => void;
  setExpiryPick: (t: number) => void;
  marginText: string;
  setMarginText: (s: string) => void;
}) {
  const { data, calc } = props;
  const id = useId();
  const last = data.last.boundary;
  const expiries = validExpiries(last);
  const { account } = useWallet();
  const balance = useUsdcBalance(account?.address ?? null);

  return (
    <>
      <div className={own.field}>
        <label className={own.label} htmlFor={`${id}-n`}>
          Notional
        </label>
        <div className={`${styles.inputWrap} ${calc.notionalBad ? styles.invalid : ""}`}>
          <input
            id={`${id}-n`}
            inputMode="decimal"
            autoComplete="off"
            value={props.notionalText}
            onChange={(e) => props.setNotionalText(e.target.value)}
            aria-describedby={`${id}-nh`}
            aria-invalid={calc.notionalBad}
          />
          <span className={styles.unit}>USDC</span>
        </div>
        <p id={`${id}-nh`} className={calc.notionalBad ? styles.error : own.help}>
          100 to 10,000 USDC. The rates apply to this amount; it is not deposited.
        </p>
      </div>

      <div className={own.field}>
        <label className={own.label} htmlFor={`${id}-e`}>
          Expiry, 00:00 UTC
        </label>
        <select
          id={`${id}-e`}
          className={styles.select}
          value={calc.expiry.boundary}
          onChange={(e) => props.setExpiryPick(Number(e.target.value))}
        >
          {expiries.map((e) => (
            <option key={e.boundary} value={e.boundary}>
              {dayMonth(e.boundary)} {isoDate(e.boundary).slice(0, 4)} · {e.prints} prints
            </option>
          ))}
        </select>
        <p className={own.help}>
          Counted from the latest Phoenix print ({stamp(last)}): 24 to 744 prints away.
        </p>
      </div>

      <div className={own.field}>
        <label className={own.label} htmlFor={`${id}-m`}>
          Margin
        </label>
        <div className={`${styles.inputWrap} ${calc.marginBad ? styles.invalid : ""}`}>
          <input
            id={`${id}-m`}
            inputMode="decimal"
            autoComplete="off"
            placeholder={calc.im !== null ? usdc(calc.im) : ""}
            value={props.marginText}
            onChange={(e) => props.setMarginText(e.target.value)}
            aria-describedby={`${id}-mh`}
            aria-invalid={calc.marginBad}
          />
          <span className={styles.unit}>USDC</span>
        </div>
        <p id={`${id}-mh`} className={calc.marginBad ? styles.error : own.help}>
          Defaults to the initial margin{calc.im !== null ? ` (${usdc(calc.im)} USDC)` : ""}. You
          can post more; not less.
        </p>
      </div>

      {account ? (
        <p className={own.help}>
          Wallet USDC on Solana mainnet:{" "}
          {balance.kind === "ok" ? (
            <span className="num">{usdc(balance.atoms)}</span>
          ) : balance.kind === "error" ? (
            "could not be read"
          ) : (
            "reading…"
          )}
        </p>
      ) : null}
    </>
  );
}

/** The ticket's summary: the indicative fixed rate and the costs, above the button. */
function QuoteSummary({ calc }: { calc: Calc }) {
  const { t, anchor, problems } = calc;
  if (problems.length > 0) {
    return (
      <ul className={styles.error} role="alert">
        {problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    );
  }
  if (anchor === null) return null; // public edition: the notice is in the costs panel
  if (!anchor.ok) return <AnchorUnavailable anchor={anchor} />;
  if (!t) return null;
  return (
    <div className={own.quote}>
      <div className={own.rate}>
        <span className={pre.rateLabel}>
          <span className={own.label}>Indicative fixed rate</span>
          <span className={pre.tag}>Indicative, not a live quote</span>
        </span>
        <span className={own.big}>
          <Rate wad={t.quote} />
        </span>
        <span className={own.rateSub}>
          per hour, fixed until expiry
          <AnnualInline wad={t.quote} />
        </span>
      </div>
      {!t.withinCap ? (
        <p className={styles.error} role="alert">
          Outside the {plusMinus(t.cap)} cap: an open at this rate would fail.
        </p>
      ) : null}
      <dl className={own.rows}>
        <div>
          <dt>Opening fee ({t.feeBps.toString()} bps)</dt>
          <dd className="num">{usdc(t.fee)} USDC</dd>
        </div>
        <div>
          <dt>Margin you post</dt>
          <dd className="num">{usdc(t.margin)} USDC</dd>
        </div>
        <div>
          <dt>Prints to expiry</dt>
          <dd className="num">{calc.expiry.prints}</dd>
        </div>
      </dl>
      <SignLabel />
    </div>
  );
}

function AnchorUnavailable({ anchor }: { anchor: Extract<AnchorSeed, { ok: false }> }) {
  return (
    <p className={styles.muted}>
      No indicative rate:{" "}
      {anchor.reason === "ceiling"
        ? "a print in the last 168 hours is above the 0.10% hard ceiling, which sync never applies."
        : `the last 168 hours hold ${anchor.have} Phoenix prints, not 168, and missing hours are not filled.`}
    </p>
  );
}

const CASE_LABEL: Record<PnlRow["case"], string> = {
  "cap-low": "Lowest possible print (the cap)",
  latest: "Latest Phoenix print",
  fixed: "A print equal to your fixed rate",
  "cap-high": "Highest possible print (the cap)",
};
const VS = { [-1]: "below fixed", 0: "at fixed", 1: "above fixed" } as const;

function TicketBody({
  t,
  side,
  notional,
  expiry,
  latest,
}: {
  t: Ticket;
  side: Side;
  notional: bigint;
  expiry: { boundary: number; prints: number };
  latest: MarketFundingOk["last"] | null;
}) {
  return (
    <div className={pre.body}>
      <section className={pre.block} aria-labelledby="costs-h">
        <h3 id="costs-h" className={pre.blockTitle}>
          Costs and margin
        </h3>
        <dl className={own.rows}>
          <div>
            <dt>Side, notional</dt>
            <dd>
              {side === 1n ? "Long Floating" : "Short Floating"}, {usdc(notional)} USDC
            </dd>
          </div>
          <div>
            <dt>Expiry</dt>
            <dd>
              {stamp(expiry.boundary)} · {expiry.prints} prints
            </dd>
          </div>
          <div>
            <dt>Opening fee ({t.feeBps.toString()} bps of notional)</dt>
            <dd className="num">{usdc(t.fee)} USDC</dd>
          </div>
          <div>
            <dt>Initial margin, im ({pct(t.imBps * 10n ** 14n, 0)}%)</dt>
            <dd className="num">{usdc(t.im)} USDC</dd>
          </div>
          <div>
            <dt>Maintenance margin, mm ({pct(t.mmBps * 10n ** 14n, 0)}%)</dt>
            <dd className="num">{usdc(t.mm)} USDC</dd>
          </div>
          <div>
            <dt>Margin you post</dt>
            <dd className="num">{usdc(t.margin)} USDC</dd>
          </div>
          <div>
            <dt>Cap: the bound on any applied print</dt>
            <dd className="num">{plusMinus(t.cap)} per hour</dd>
          </div>
        </dl>
        {t.problems.length > 0 ? (
          <ul className={styles.error} role="alert">
            {t.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className={pre.block} aria-labelledby="pnl-h">
        <h3 id="pnl-h" className={pre.blockTitle}>
          Profit or loss of one hour
        </h3>
        <div className={styles.tableWrap}>
          <table className={pre.table}>
            <caption>
              One applied print on this position, before fees. Prints beyond the cap are applied at
              the cap.
            </caption>
            <thead>
              <tr>
                <th scope="col">Print per hour</th>
                <th scope="col">Against fixed</th>
                <th scope="col">You get</th>
              </tr>
            </thead>
            <tbody>
              {t.pnlPerHour.map((r) => (
                <tr key={r.case}>
                  <td>
                    <Rate wad={r.print} />
                    <div className={pre.caseLabel}>
                      {CASE_LABEL[r.case]}
                      {r.case === "latest" && latest
                        ? `, ${hhmm(latest.boundary)} UTC (Phoenix, external)${r.raw !== r.print ? ", capped" : ""}`
                        : ""}
                    </div>
                  </td>
                  <td className={pre.vs}>{VS[r.vsFixed]}</td>
                  <td>
                    <Amount atoms={r.pnl} dp={4} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={own.callout}>
          <strong>Worst case: you can lose the margin you post.</strong> One print moves this
          position by at most {usdc(t.worstPrintMove)} USDC: twice the cap, the bound for any fixed
          rate a pool can quote. When your margin plus profit or loss falls below mm, anyone can
          liquidate the position; you never owe more than your margin.
        </p>
      </section>

      <section className={`${pre.block} ${pre.wideBlock}`} aria-labelledby="close-h">
        <h3 id="close-h" className={pre.blockTitle}>
          Closing early
        </h3>
        <div className={pre.closeGrid}>
          <div className={pre.plain}>
            <p>
              Before expiry you can close at any time. You receive your margin, plus the profit or
              loss of the prints applied so far, plus the remaining prints valued at the
              pool&rsquo;s unwind quote for the opposite side, minus a {t.closeFeeBps.toString()}{" "}
              bps close fee (03 §3.7). You set a minimum payout; the close fails rather than pay
              less.
            </p>
            <p>
              In the seconds after each hour, before that hour&rsquo;s print is applied, a close
              would value it at the cap against you. The app waits for the print by default.
            </p>
          </div>
          {t.closeNow ? (
            <dl className={own.rows}>
              <div>
                <dt>Closed straight after opening, nothing changed: unwind quote</dt>
                <dd>
                  <Rate wad={t.closeNow.fUnwind} /> per hour
                  <AnnualInline wad={t.closeNow.fUnwind} />
                </dd>
              </div>
              <div>
                <dt>Remaining {expiry.prints} prints at that quote</dt>
                <dd>
                  <Amount atoms={t.closeNow.pnlMtm} />
                </dd>
              </div>
              <div>
                <dt>Close fee</dt>
                <dd className="num">{usdc(t.closeNow.closeFee)} USDC</dd>
              </div>
              <div>
                <dt>You would get back, of {usdc(t.margin)} USDC margin</dt>
                <dd className="num">{usdc(t.closeNow.payout)} USDC</dd>
              </div>
            </dl>
          ) : null}
        </div>
      </section>
    </div>
  );
}
