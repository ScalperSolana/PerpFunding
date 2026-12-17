"use client";

import {
  POSITION_LEN,
  addMargin,
  associatedTokenAddress,
  claimPosition,
  closePosition,
  decodePosition,
  distanceToLiquidation,
  marketAccounts,
  minPayout,
  pending,
  positionValue,
  quoteClose,
  removeMargin,
  settlePosition,
  type Market,
  type Position,
} from "@funding/sdk";
import { parseUsdc, signedPct, simpleAnnual, usdc } from "@funding/feed-client";
import { getCreateAssociatedTokenIdempotentInstructionAsync } from "@solana-program/token";
import type { Address, Base58EncodedBytes, Instruction } from "@solana/kit";
import type { UiWalletAccount } from "@wallet-standard/react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { TxLine } from "@/components/pool/PoolLive";
import { Amount, Rate } from "@/components/trading/Figures";
import styles from "@/components/trading/Trading.module.css";
import { useChain, type MarketView } from "@/lib/client/chain";
import { POSITIONS_CHANGED, positionsChanged } from "@/lib/client/events";
import { useHold } from "@/lib/client/useHold";
import { PHASE_TEXT, useTx } from "@/lib/client/useTx";
import { marketGates } from "@/lib/marketGate";
import { usdcFloor } from "@/lib/money";
import { dayMonth, stamp } from "@/lib/time";
import own from "./PositionsLive.module.css";

const OWNER_OFFSET = 40n;
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

interface Row {
  address: Address;
  data: Uint8Array;
  p: Position;
}

/** The wallet's positions on the funding network, by `getProgramAccounts` on owner (Q119). */
function usePositions(owner: string | null): {
  rows: Row[] | null;
  error: string | null;
  readAt: number | null;
} {
  const { network, rpc } = useChain();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readAt, setReadAt] = useState<number | null>(null);
  useEffect(() => {
    if (!network || !rpc || !owner) return;
    let alive = true;
    const read = () =>
      rpc
        .getProgramAccounts(network.programId, {
          encoding: "base64",
          commitment: "confirmed",
          filters: [
            { dataSize: BigInt(POSITION_LEN) },
            {
              memcmp: {
                offset: OWNER_OFFSET,
                bytes: owner as unknown as Base58EncodedBytes,
                encoding: "base58",
              },
            },
          ],
        })
        .send()
        .then((res) => {
          if (!alive) return;
          const list = (
            res as unknown as { pubkey: Address; account: { data: [string, string] } }[]
          ).map((a) => {
            const data = b64(a.account.data[0]);
            return { address: a.pubkey, data, p: decodePosition(data) };
          });
          list.sort((a, b) => Number(b.p.openedAt - a.p.openedAt));
          setRows(list);
          setReadAt(Date.now());
          setError(null);
        })
        .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    void read();
    // Positions change by the wallet's own transactions (POSITIONS_CHANGED) or a keeper's settle
    // or liquidation: every 10 s is enough, whatever the market snapshot's cadence.
    const id = setInterval(read, 10_000);
    window.addEventListener(POSITIONS_CHANGED, read);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener(POSITIONS_CHANGED, read);
    };
  }, [network, rpc, owner]);
  return { rows: owner ? rows : null, error, readAt };
}

interface Figures {
  equity: bigint;
  pnlFinal: bigint;
  /** Distance to liquidation: USDC above maintenance, and worst-case prints to get there. */
  d: { usdc: bigint; prints: bigint | null };
  close: { payout: bigint; pnlMtm: bigint; pnlPending: bigint } | null;
  floor: bigint | null;
}

interface Item {
  row: Row;
  view: MarketView;
  m: Market;
  sealed: boolean;
  frozen: boolean;
  open: boolean;
  expiryT: number;
  f: Figures | null;
}

function itemOf(row: Row, view: MarketView, now: bigint): Item {
  const m = view.market!;
  const p = row.p;
  const series = m.series.find((s) => s.expiryK === p.expiryK && s.state !== "Empty");
  const sealed = series?.state === "Sealed";
  const frozen = m.status === "Frozen";
  const open = p.status === "Open";
  let f: Figures | null = null;
  try {
    const v = positionValue(view.data!, row.data);
    const d = distanceToLiquidation(view.data!, row.data);
    const close = open && !sealed && !frozen ? quoteClose(view.data!, row.data, now) : null;
    f = {
      equity: v.equity,
      pnlFinal: v.pnlFinal,
      d,
      close,
      floor: close ? minPayout(view.data!, row.data, now) : null,
    };
  } catch {
    f = null;
  }
  return {
    row,
    view,
    m,
    sealed,
    frozen,
    open,
    expiryT: Number(m.genesisBoundary) + 3600 * p.expiryK,
    f,
  };
}

/**
 * The wallet's positions as a table (research/p6-redesign.md, plan/P6-live.md task 8): one row
 * per position with Close, a row expands for the details and the margin controls. With
 * `market`, only that market's positions and a one-line account summary (Trade's account panel).
 */
export function PositionsTable({
  account,
  market,
  empty,
}: {
  account: UiWalletAccount;
  market?: MarketView;
  empty: ReactNode;
}) {
  const { snapshot } = useChain();
  const [notice, setNotice] = useState<string | null>(null);
  const { rows, error, readAt } = usePositions(account.address);
  // A failed read keeps the last rows, says when they were read, and turns their actions off
  // until a read succeeds (review 2, R2-L6: the connection banner covers only the markets).
  if (error && !rows) return <p className={styles.error}>Positions could not be read: {error}</p>;
  const readFailed = error !== null;
  if (!rows || !snapshot)
    return (
      <div className={own.loading} aria-busy="true">
        <span className="skeleton" style={{ width: "62%" }} aria-hidden="true" />
        <span className="skeleton" style={{ width: "48%" }} aria-hidden="true" />
        <p role="status">Reading positions…</p>
      </div>
    );
  const now = snapshot.now;
  const items = rows
    .filter((r) => !market || r.p.market === market.address)
    .flatMap((r) => {
      const view = snapshot.markets.find((m) => m.address === r.p.market);
      return view?.market ? [itemOf(r, view, now)] : [];
    });
  const banner = (
    <>
      {readFailed ? (
        <p className={styles.error} role="alert">
          Positions last read at{" "}
          {readAt !== null ? new Date(readAt).toISOString().slice(11, 19) : "?"} UTC; the latest
          read failed ({error}). Their actions are off until a read succeeds.
        </p>
      ) : null}
      {notice ? (
        <p className={own.notice} role="status">
          {notice}
        </p>
      ) : null}
    </>
  );
  if (items.length === 0) {
    return (
      <div className={own.empty}>
        {banner}
        {empty}
      </div>
    );
  }
  const sum = (g: (i: Item) => bigint) => items.reduce((a, i) => a + g(i), 0n);
  // Mark-to-market exists only for positions with a close quote (open, series live, market not
  // frozen); the others are not counted as zero.
  const quoted = items.filter((i) => i.f?.close);
  return (
    <div className={own.list} data-inline={market ? "" : undefined}>
      {banner}
      <div className={own.strip}>
        <div className={own.cell}>
          <span className={own.cellLabel}>
            {market ? `Your ${market.symbol}-PERP` : "Your positions"}
          </span>
          <span className={own.cellValue}>
            {items.length} position{items.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className={own.cell}>
          <span className={own.cellLabel}>Margin</span>
          <span className={own.cellValue}>{usdc(sum((i) => i.row.p.margin))} USDC</span>
        </div>
        <div className={own.cell}>
          <span className={own.cellLabel}>Equity</span>
          <span className={own.cellValue}>{usdc(sum((i) => i.f?.equity ?? 0n))} USDC</span>
        </div>
        <div className={own.cell}>
          <span className={own.cellLabel}>Accrued PnL</span>
          <span className={own.cellValue}>
            <Amount atoms={sum((i) => i.f?.pnlFinal ?? 0n)} />
          </span>
          <span className={own.cellSub}>applied prints</span>
        </div>
        <div className={own.cell}>
          <span className={own.cellLabel}>Mark-to-market</span>
          <span className={own.cellValue}>
            {quoted.length > 0 ? (
              <Amount atoms={quoted.reduce((a, i) => a + i.f!.close!.pnlMtm, 0n)} />
            ) : (
              "n/a"
            )}
          </span>
          <span className={own.cellSub}>
            estimate, remaining hours
            {quoted.length > 0 && quoted.length < items.length
              ? ` (${quoted.length} of ${items.length})`
              : ""}
          </span>
        </div>
        {market ? null : (
          <div className={own.cell}>
            <span className={own.cellLabel}>Claimable</span>
            <span className={own.cellValue}>{usdc(sum((i) => i.row.p.claimable))} USDC</span>
          </div>
        )}
      </div>
      <div className={`${styles.tableWrap} ${own.tablePanel}`}>
        <table className={own.table}>
          <thead>
            <tr>
              {market ? null : (
                <th scope="col" className={own.text}>
                  Market
                </th>
              )}
              <th scope="col" className={own.text}>
                Side
              </th>
              <th scope="col" className={own.text}>
                Expiry
              </th>
              <th scope="col">Notional</th>
              <th scope="col">Fixed, per hour</th>
              <th scope="col">Accrued</th>
              <th scope="col">Mark-to-market</th>
              <th scope="col">Margin</th>
              <th scope="col">To liquidation</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          {items.map((i) => (
            <PositionRow
              key={i.row.address}
              item={i}
              now={now}
              account={account}
              showMarket={!market}
              readFailed={readFailed}
              onDone={(msg) => {
                setNotice(msg);
                positionsChanged();
              }}
            />
          ))}
        </table>
      </div>
    </div>
  );
}

function PositionRow({
  item,
  now,
  account,
  showMarket,
  readFailed,
  onDone,
}: {
  item: Item;
  now: bigint;
  account: UiWalletAccount;
  showMarket: boolean;
  readFailed: boolean;
  onDone: (message: string) => void;
}) {
  const { network, snapshot, stale: chainStale } = useChain();
  const stale = chainStale || readFailed;
  const tx = useTx(account);
  const id = useId();
  const { row, view, m, sealed, frozen, open, f } = item;
  const p = row.p;
  const gates = snapshot?.config ? marketGates(m, snapshot.config, now) : null;
  const hold = useHold(gates?.close ?? null, now);
  const [expanded, setExpanded] = useState(false);
  const [marginText, setMarginText] = useState("");
  const marginAmount = parseUsdc(marginText);
  const live = open && !sealed && !frozen;
  const pendingNow = gates?.pending ?? 0;
  const cols = showMarket ? 10 : 9;

  const doClose = (maxPending = 0) =>
    tx
      .run(async (signer) => {
        if (!network || !f?.close) throw new Error("nothing to send");
        const owner = account.address as Address;
        const accounts = await marketAccounts(network, view.address, m.phoenixMarket);
        const ownerUsdc = await associatedTokenAddress(owner, network.usdcMint);
        return {
          pending: pending(m, now),
          instructions: [
            // Q121: the payout needs the wallet's USDC account; create it if it was closed.
            await getCreateAssociatedTokenIdempotentInstructionAsync({
              payer: signer,
              owner,
              mint: network.usdcMint,
            }),
            closePosition(accounts, {
              owner,
              position: row.address,
              ownerUsdc,
              maxPending,
              minPayout: f.floor ?? 0n,
            }),
          ],
        };
      }, `Close the ${view.symbol}-PERP position`)
      .then(
        (r) =>
          r && onDone(`Closed the ${view.symbol} position. Signature ${r.signature.slice(0, 16)}…`),
      );

  const doMargin = (kind: "add" | "remove") =>
    tx
      .run(
        async () => {
          if (!network || marginAmount === null || marginAmount <= 0n)
            throw new Error("Enter an amount in USDC.");
          const owner = account.address as Address;
          const accounts = await marketAccounts(network, view.address, m.phoenixMarket);
          const ownerUsdc = await associatedTokenAddress(owner, network.usdcMint);
          const a = { owner, position: row.address, ownerUsdc, amount: marginAmount };
          return {
            pending: pending(m, now),
            instructions: [kind === "add" ? addMargin(accounts, a) : removeMargin(accounts, a)],
          };
        },
        `${kind === "add" ? "Add margin to" : "Remove margin from"} the ${view.symbol}-PERP position`,
      )
      .then((r) => {
        if (!r) return;
        setMarginText("");
        onDone(`${kind === "add" ? "Added" : "Removed"} margin on the ${view.symbol} position.`);
      });

  const doSettleClaim = () =>
    tx
      .run(
        async (signer) => {
          if (!network) throw new Error("nothing to send");
          const owner = account.address as Address;
          const accounts = await marketAccounts(network, view.address, m.phoenixMarket);
          const ownerUsdc = await associatedTokenAddress(owner, network.usdcMint);
          const ixs: Instruction[] = [
            await getCreateAssociatedTokenIdempotentInstructionAsync({
              payer: signer,
              owner,
              mint: network.usdcMint,
            }),
          ];
          if (open) ixs.push(settlePosition(accounts, { signer: owner, position: row.address }));
          ixs.push(
            claimPosition(accounts, { signer: owner, position: row.address, owner, ownerUsdc }),
          );
          return { pending: pending(m, now), instructions: ixs };
        },
        `${open ? "Settle and claim" : "Claim"} the ${view.symbol}-PERP position`,
      )
      .then(
        (r) =>
          r &&
          onDone(
            `${open ? "Settled and claimed" : "Claimed"} the ${view.symbol} position. Signature ${r.signature.slice(0, 16)}…`,
          ),
      );

  // remove_margin refuses more than the margin itself as well as equity below the initial
  // margin (review L4).
  const aboveIm = f && f.equity > p.im ? f.equity - p.im : 0n;
  const removable = aboveIm < p.margin ? aboveIm : p.margin;
  const busy = tx.state.kind === "busy" ? PHASE_TEXT[tx.state.phase] : null;
  const action = live ? (
    <button
      type="button"
      className={own.rowBtn}
      disabled={tx.busy || hold.held || stale}
      onClick={() => doClose()}
    >
      {busy ?? (hold.held ? "Waiting for this hour's rate" : "Close")}
    </button>
  ) : open || p.status !== "Open" ? (
    <button
      type="button"
      className={own.rowPrimary}
      disabled={tx.busy || stale || (p.status === "Unfunded" && m.lpCash === 0n)}
      title={
        p.status === "Unfunded" && m.lpCash === 0n
          ? "The pool has no cash yet; the unpaid amount is paid first as cash comes in."
          : undefined
      }
      onClick={doSettleClaim}
    >
      {busy ?? (open ? "Settle and claim" : "Claim")}
    </button>
  ) : null;
  const side = (
    <span className={own.side} data-side={p.side === 1 ? "long" : "short"}>
      {p.side === 1 ? "Long" : "Short"}
    </span>
  );
  const status =
    sealed && open ? (
      <span className={own.status}>expired</span>
    ) : !open ? (
      <span className={own.status}>{p.status}</span>
    ) : null;

  return (
    <tbody className={own.group} data-expanded={expanded ? "" : undefined}>
      <tr className={own.main}>
        {showMarket ? (
          <th scope="row" className={`${own.text} ${own.market}`}>
            {view.symbol}-PERP
          </th>
        ) : null}
        <td className={`${own.text} ${own.sideCell}`}>
          {side}
          {status}
        </td>
        <td className={`num ${own.text}`} data-label="Expiry">
          {dayMonth(item.expiryT)}
        </td>
        <td className="num" data-label="Notional">
          {usdc(p.notional, 0)}
        </td>
        <td data-label="Fixed, per hour">
          <Rate wad={p.fixedRate} dp={5} />
          <span className={own.annual}>
            <span className="num">{signedPct(simpleAnnual(p.fixedRate), 2)}%</span> simple annual
          </span>
        </td>
        <td data-label="Accrued">{f ? <Amount atoms={f.pnlFinal} /> : "n/a"}</td>
        <td data-label="Mark-to-market">
          {f?.close ? <Amount atoms={f.close.pnlMtm} /> : <span className={own.na}>n/a</span>}
        </td>
        <td className="num" data-label="Margin">
          {usdc(p.margin)}
        </td>
        <td data-label="To liquidation">
          {f && open ? (
            <LiqGauge d={f.d} buffer={p.im - p.mm} />
          ) : (
            <span className={own.na}>n/a</span>
          )}
        </td>
        <td className={own.actionsTd}>
          <div className={own.actionsCell}>
            {action}
            <button
              type="button"
              className={own.expand}
              aria-expanded={expanded}
              aria-controls={`${id}-d`}
              aria-label={`${expanded ? "Hide" : "Show"} details`}
              onClick={() => setExpanded((x) => !x)}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path
                  d="M3.5 5.25 7 8.75l3.5-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </td>
      </tr>
      {hold.offer && f?.close ? (
        <tr className={own.sub}>
          <td colSpan={cols}>
            <div className={own.offer}>
              <p>
                The rate has not landed after a minute. You can close now at the worst case: the
                pending {gates!.pending === 1 ? "print is" : "prints are"} valued at the cap against
                you, <Amount atoms={f.close.pnlPending} /> on this position.
              </p>
              <button
                type="button"
                className={own.offerBtn}
                disabled={tx.busy || stale}
                onClick={() => doClose(gates!.pending)}
              >
                Close now at the worst-case rate
              </button>
            </div>
          </td>
        </tr>
      ) : null}
      {tx.state.kind === "failed" || tx.state.kind === "done" ? (
        <tr className={own.sub}>
          <td colSpan={cols}>
            <TxLine state={tx.state} />
          </td>
        </tr>
      ) : null}
      <tr className={own.sub} id={`${id}-d`} hidden={!expanded}>
        <td colSpan={cols}>
          <div className={own.detail}>
            <section className={own.group3} aria-label="Terms">
              <h3 className={own.groupTitle}>Terms</h3>
              <dl className={own.rows}>
                <Cell
                  label="Fixed rate, per hour"
                  node={
                    <>
                      <Rate wad={p.fixedRate} dp={5} />
                      <span className={own.annual}>
                        <span className="num">{signedPct(simpleAnnual(p.fixedRate), 2)}%</span>{" "}
                        simple annual
                      </span>
                    </>
                  }
                />
                <Cell label="Notional" value={`${usdc(p.notional, 0)} USDC`} />
                <Cell label="Expiry" value={stamp(item.expiryT)} />
                <Cell
                  label="Prints earned"
                  value={`${Math.max(0, Math.min(m.lastK, p.expiryK) - p.kOpen)} of ${p.expiryK - p.kOpen}`}
                />
              </dl>
            </section>
            <section className={own.group3} aria-label="Profit and loss">
              <h3 className={own.groupTitle}>Profit and loss</h3>
              <dl className={own.rows}>
                {f ? (
                  <Cell label="Accrued, applied prints" node={<Amount atoms={f.pnlFinal} />} />
                ) : null}
                {f?.close ? (
                  <Cell
                    label="Mark-to-market, remaining hours (estimate)"
                    node={<Amount atoms={f.close.pnlMtm} />}
                  />
                ) : null}
                {f?.close && pendingNow > 0 ? (
                  <Cell
                    label="Pending prints at the cap against you"
                    node={<Amount atoms={f.close.pnlPending} />}
                  />
                ) : null}
                {f?.close ? (
                  <Cell
                    label={
                      pendingNow > 0
                        ? `Close now pays (after fee), worst case while ${pendingNow} print${pendingNow === 1 ? " is" : "s are"} pending`
                        : "Close now pays (after fee)"
                    }
                    value={`${usdc(f.close.payout)} USDC`}
                    strong
                  />
                ) : null}
                {p.claimable > 0n ? (
                  <Cell label="Claimable" value={`${usdc(p.claimable)} USDC`} strong />
                ) : null}
                {p.unfunded > 0n ? (
                  <Cell
                    label="Unfunded (paid first from later pool cash)"
                    value={`${usdc(p.unfunded)} USDC`}
                  />
                ) : null}
              </dl>
              {f?.close ? (
                <p className={own.note}>
                  Close sends a floor of {usdc(f.floor ?? 0n)} USDC: the payout with the unwind rate
                  moved against you by 0.0001% per hour.
                </p>
              ) : null}
            </section>
            <section className={own.group3} aria-label="Margin">
              <h3 className={own.groupTitle}>Margin</h3>
              <dl className={own.rows}>
                <Cell label="Margin" value={`${usdc(p.margin)} USDC`} />
                {f ? <Cell label="Equity" value={`${usdc(f.equity)} USDC`} /> : null}
                <Cell label="Initial / maintenance" value={`${usdc(p.im)} / ${usdc(p.mm)} USDC`} />
                {f && open ? (
                  <Cell
                    label="To liquidation"
                    value={`${usdc(f.d.usdc)} USDC${f.d.prints !== null ? `, ${f.d.prints} worst-case prints` : ""}`}
                  />
                ) : null}
              </dl>
              {live && f ? (
                <div className={own.margin}>
                  <div className={own.marginRow}>
                    <div className={styles.inputWrap}>
                      <input
                        inputMode="decimal"
                        placeholder="0.00"
                        aria-label="Margin amount"
                        value={marginText}
                        onChange={(e) => setMarginText(e.target.value)}
                      />
                      <span className={styles.unit}>USDC</span>
                    </div>
                    <button
                      type="button"
                      className={own.marginBtn}
                      disabled={
                        tx.busy ||
                        stale ||
                        gates?.addMargin != null ||
                        marginAmount === null ||
                        marginAmount <= 0n
                      }
                      onClick={() => doMargin("add")}
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      className={own.marginBtn}
                      disabled={
                        tx.busy ||
                        stale ||
                        gates?.removeMargin != null ||
                        marginAmount === null ||
                        marginAmount <= 0n ||
                        marginAmount > removable
                      }
                      onClick={() => doMargin("remove")}
                    >
                      Remove
                    </button>
                  </div>
                  <p className={own.note}>
                    You can remove up to {usdcFloor(removable, 2)} USDC: equity above the initial
                    margin, at most the margin.
                    {gates?.removeMargin && gates.removeMargin !== "held"
                      ? ` ${gates.removeMargin}`
                      : ""}
                  </p>
                </div>
              ) : null}
            </section>
          </div>
        </td>
      </tr>
    </tbody>
  );
}

/**
 * Distance to liquidation as a small gauge: the USDC above the maintenance margin against the
 * initial buffer (initial − maintenance), full at or above it. Low is rose, middling amber.
 */
function LiqGauge({ d, buffer }: { d: Figures["d"]; buffer: bigint }) {
  const ratio =
    buffer > 0n ? Math.max(0, Math.min(1, Number((d.usdc * 1000n) / buffer) / 1000)) : 1;
  const level = ratio < 0.25 ? "low" : ratio < 0.6 ? "mid" : "ok";
  const text =
    `${usdc(d.usdc)} USDC above the maintenance margin` +
    (d.prints !== null ? `: ${d.prints} prints at the cap against you to liquidation` : "");
  return (
    <span className={own.gauge} title={text}>
      <span className="num">{d.prints !== null ? `${d.prints} h` : usdc(d.usdc)}</span>
      <span className={own.gaugeTrack} aria-hidden="true">
        <span
          className={own.gaugeFill}
          data-level={level}
          style={{ width: `${Math.round(ratio * 100)}%` }}
        />
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

/** A detail figure: its label left, its value right. */
function Cell({
  label,
  value,
  node,
  strong,
}: {
  label: string;
  value?: string;
  node?: ReactNode;
  strong?: boolean;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={`num ${strong ? own.strong : ""}`}>{node ?? value}</dd>
    </div>
  );
}
