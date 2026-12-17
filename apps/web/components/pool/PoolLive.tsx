"use client";

import {
  amountForShares,
  associatedTokenAddress,
  decodeLpPosition,
  lpAddress,
  marketAccounts,
  minAmount,
  minShares,
  pending,
  sharePrice,
  sharesForDeposit,
  valuation,
  withdrawLiquidity,
  WAD,
  type LpPosition,
} from "@funding/sdk";
import { parseUsdc, usdc } from "@funding/feed-client";
import { getCreateAssociatedTokenIdempotentInstructionAsync } from "@solana-program/token";
import type { Address } from "@solana/kit";
import type { UiWalletAccount } from "@wallet-standard/react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import styles from "@/components/trading/Trading.module.css";
import { Disclosures } from "@/components/ui/Disclosures";
import { ScreenSkeleton } from "@/components/ui/Skeleton";
import { FeedBadge } from "@/components/ui/FeedBadge";
import { ChainGate } from "@/components/wallet/ChainGate";
import { ConnectWallet } from "@/components/wallet/ConnectWallet";
import { useBalances } from "@/lib/client/balances";
import { useChain, type MarketView } from "@/lib/client/chain";
import { POSITIONS_CHANGED } from "@/lib/client/events";
import { readPermit, useWalletPermit } from "@/lib/client/permit";
import { PHASE_TEXT, useTx } from "@/lib/client/useTx";
import { useWallet } from "@/lib/client/wallet";
import { useHold } from "@/lib/client/useHold";
import { explainCode } from "@/lib/copy/errors";
import { marketGates } from "@/lib/marketGate";
import { INVITE_ONLY, buildDeposit, gateBits, permitWait, quoteBits } from "@/lib/permit";
import { stamp } from "@/lib/time";
import own from "./PoolLive.module.css";

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** `shares × price / WAD` in USDC atoms: an informational value at the share price. */
const sharesValue = (shares: bigint, price: bigint) => (shares * price) / WAD;

/**
 * The live pool panel (06 §6.5 "Pool panel", plan/P6-live.md task 6): the wallet's position
 * first, the market's pool figures by the program's own valuation at the cluster's clock with
 * cover against NAV, and deposit and withdraw on the right with their quotes and the default
 * 10 bps tolerance.
 */
export function PoolLive() {
  const { snapshot, math, error, stale } = useChain();
  const live = snapshot?.markets.filter((m) => m.market !== null) ?? [];
  const [symbol, setSymbol] = useState<string | null>(null);
  const view = live.find((m) => m.symbol === symbol) ?? live[0] ?? null;

  if (math === "error") {
    return (
      <p className={styles.error}>The program&rsquo;s maths could not load. Reload the page.</p>
    );
  }
  if (!snapshot || math !== "ready") {
    return (
      <ScreenSkeleton
        cells={3}
        note={error ? `Reading the network: ${error}` : "Reading the network…"}
      />
    );
  }
  if (!view) {
    return <p className={styles.muted}>No market exists on this network yet.</p>;
  }
  return (
    <div className={own.page}>
      <div className={own.head}>
        <div className={own.tabs} role="tablist" aria-label="Market">
          {live.map((m) => (
            <button
              key={m.symbol}
              type="button"
              role="tab"
              aria-selected={m.symbol === view.symbol}
              className={own.tab}
              onClick={() => setSymbol(m.symbol)}
            >
              {m.symbol}-PERP<span className={own.tabWord}> pool</span>
            </button>
          ))}
        </div>
        <FeedBadge state={{ kind: "live", market: view.market!, now: snapshot.now, stale }} />
      </div>
      <PoolFor view={view} now={snapshot.now} configData={snapshot.configData} />
    </div>
  );
}

function PoolFor({
  view,
  now,
  configData,
}: {
  view: MarketView;
  now: bigint;
  configData: Uint8Array | null;
}) {
  const m = view.market!;
  const data = view.data!;
  const v = useMemo(() => valuation(data, now), [data, now]);
  const price = useMemo(() => sharePrice(data, now), [data, now]);
  const { account } = useWallet();

  return (
    <div className={own.layout}>
      {account ? (
        <ChainGate account={account}>
          <LpForm
            key={`${view.symbol}:${account.address}`}
            account={account}
            view={view}
            now={now}
            price={price}
            configData={configData}
          />
        </ChainGate>
      ) : (
        <>
          <section className={own.position} aria-label="Your position">
            <div className={own.connectRow}>
              <p>Connect a wallet to see your shares and to deposit or withdraw.</p>
              <ConnectWallet align="start" />
            </div>
          </section>
          <section className={own.formPanel} data-empty="" aria-label="Deposit or withdraw">
            <p className={own.formEmpty}>Deposit and withdraw need a connected wallet.</p>
          </section>
        </>
      )}

      <section className={own.pool} aria-labelledby="pool-h">
        <div className={own.poolHead}>
          <h2 id="pool-h" className={own.title}>
            {view.symbol}-PERP pool
          </h2>
          <span className={own.read}>Read at the network&rsquo;s clock, {stamp(Number(now))}</span>
        </div>
        <dl className={own.figures}>
          <Figure label="Pool value (LP NAV)" value={`${usdc(v.nav)} USDC`} lead />
          <Figure label="Share price" value={`${usdc((price * 1_000_000n) / WAD, 6)} USDC`} />
          <Figure label="Total shares" value={usdc(m.totalShares, 2)} />
          <Figure label="Open interest" value={`${usdc(m.grossOi, 0)} USDC`} />
        </dl>
        <CoverGauge nav={v.nav} cover={v.cover} buffer={v.buffer} />
        <dl className={own.figures}>
          <Figure
            label="Cover"
            value={`${usdc(v.cover)} USDC`}
            hint="What the pool owes if every remaining print of every open position hit the cap against it."
            swatch="cover"
          />
          <Figure label="Buffer" value={`${usdc(v.buffer)} USDC`} swatch="buffer" />
          <Figure
            label="Unvested fees"
            value={`${usdc(m.unvestedFees)} USDC`}
            hint="Reach the pool value evenly over 24 hours."
          />
          <Figure label="Bad debt" value={`${usdc(m.badDebt)} USDC`} />
        </dl>
        {v.pending > 0 ? (
          <p className={own.note}>
            {v.pending} print{v.pending > 1 ? "s are" : " is"} pending. Withdrawal values below
            price them as if they went fully against the pool; the next sync applies them.
          </p>
        ) : null}
        <ul className={own.rules}>
          <li>LP deposits are at risk: the pool can lose.</li>
          <li>Every deposit restarts a 24-hour lock on all of the wallet&rsquo;s shares.</li>
          <li>A withdrawal is refused while the pool needs the money as cover.</li>
        </ul>
      </section>

      <div className={own.disc}>
        <Disclosures lead="Before you deposit" />
      </div>
    </div>
  );
}

/**
 * Cover and buffer against the pool's value (06 §6.5 "cover and buffer against NAV"): the
 * widths only place the program's figures; no new figure is computed or shown.
 */
function CoverGauge({ nav, cover, buffer }: { nav: bigint; cover: bigint; buffer: bigint }) {
  const share = (x: bigint) =>
    nav > 0n ? Math.max(0, Math.min(1, Number((x * 10_000n) / nav) / 10_000)) : 0;
  const c = share(cover);
  const b = Math.min(1 - c, share(buffer));
  const text = `Cover ${usdc(cover)} USDC and buffer ${usdc(buffer)} USDC against a pool value of ${usdc(nav)} USDC`;
  return (
    <div className={own.gauge}>
      <div className={own.gaugeTrack} role="img" aria-label={text} title={text}>
        <span className={own.gaugeCover} style={{ width: `${c * 100}%` }} />
        <span className={own.gaugeBuffer} style={{ width: `${b * 100}%` }} />
      </div>
      <p className={own.gaugeCaption}>
        {nav > 0n
          ? "Cover and buffer against the pool value."
          : "The pool has no value yet, so there is nothing to measure cover against."}
      </p>
    </div>
  );
}

function Figure({
  label,
  value,
  hint,
  lead,
  swatch,
}: {
  label: string;
  value: string;
  hint?: string;
  lead?: boolean;
  swatch?: "cover" | "buffer";
}) {
  return (
    <div title={hint} className={lead ? own.lead : undefined}>
      <dt>
        {swatch ? <i className={own.swatch} data-kind={swatch} aria-hidden="true" /> : null}
        {label}
      </dt>
      <dd className="num">{value}</dd>
    </div>
  );
}

/** The wallet's LP position (undefined until read) and whether the latest read failed (R2-L6). */
export function useLp(
  owner: string,
  view: MarketView,
  tick: string,
): { lp: LpPosition | null | undefined; failed: boolean } {
  const { network, rpc } = useChain();
  const [lp, setLp] = useState<LpPosition | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!network || !rpc) return;
    let alive = true;
    const read = () =>
      (async () => {
        const at = await lpAddress(network.programId, view.address, owner as Address);
        const r = await rpc
          .getAccountInfo(at, { encoding: "base64", commitment: "confirmed" })
          .send();
        if (alive) {
          setLp(r.value ? decodeLpPosition(b64(r.value.data[0])) : null);
          setFailed(false);
        }
      })().catch(() => {
        // Keep the last read, but say so and turn Deposit and Withdraw off (review 2, R2-L6).
        if (alive) setFailed(true);
      });
    void read();
    // Also after a transaction settles from the page-wide pending note (PendingTxs).
    const onChange = () => void read();
    window.addEventListener(POSITIONS_CHANGED, onChange);
    return () => {
      alive = false;
      window.removeEventListener(POSITIONS_CHANGED, onChange);
    };
  }, [network, rpc, owner, view.address, tick]);
  return { lp, failed };
}

/** The value of `shares` by the withdrawal formula (06 §6.5), or null when it cannot be had. */
function useExitValue(data: Uint8Array, shares: bigint, now: bigint) {
  return useMemo(() => {
    try {
      return amountForShares(data, shares, now);
    } catch {
      return null;
    }
  }, [data, shares, now]);
}

/** The wallet's shares, their withdrawal value and the lock, as one strip. */
function PositionStrip({
  lp,
  exitValue,
  usdcAtoms,
}: {
  lp: LpPosition | null | undefined;
  exitValue: ReturnType<typeof amountForShares> | null;
  usdcAtoms?: bigint | null | undefined;
}) {
  const shares = lp?.shares ?? 0n;
  return (
    <dl className={own.strip}>
      <div className={own.cell}>
        <dt>Your shares</dt>
        <dd className="num">{lp === undefined ? "…" : usdc(shares, 2)}</dd>
      </div>
      <div className={own.cell}>
        <dt>
          {shares > 0n && exitValue && exitValue.pending > 0
            ? "Withdrawal value, at least"
            : "Withdrawal value now"}
        </dt>
        <dd className="num">
          {lp === undefined
            ? "…"
            : shares === 0n
              ? // No shares: nothing to value. The SDK is not asked, since it refuses a pool
                // that has no shares at all (`amount_for_shares` divides by the total).
                `${usdc(0n)} USDC`
              : exitValue
                ? `${usdc(exitValue.amount)} USDC`
                : "unavailable"}
        </dd>
      </div>
      <div className={own.cell}>
        <dt>Locked until</dt>
        <dd className="num">
          {lp && lp.lockUntil > 0n ? (
            stamp(Number(lp.lockUntil))
          ) : (
            <span className={own.words}>Not locked</span>
          )}
        </dd>
      </div>
      {usdcAtoms !== undefined ? (
        <div className={own.cell}>
          <dt>Test USDC in the wallet</dt>
          <dd className="num">{usdcAtoms === null ? "…" : usdc(usdcAtoms)}</dd>
        </div>
      ) : null}
    </dl>
  );
}

/** Trade's "Pool shares" tab: the wallet's shares in this market's pool. */
export function PoolShares({ account, view }: { account: UiWalletAccount; view: MarketView }) {
  const { snapshot } = useChain();
  const now = snapshot?.now ?? 0n;
  const { lp, failed } = useLp(account.address, view, "0");
  const exitValue = useExitValue(view.data!, lp?.shares ?? 0n, now);
  return (
    <div className={own.shares}>
      <PositionStrip lp={lp} exitValue={exitValue} />
      <p className={own.sharesNote}>
        {failed ? "These are the last figures read; the latest read failed. " : ""}
        {lp === null || lp?.shares === 0n ? `No shares in the ${view.symbol}-PERP pool. ` : ""}
        <Link href="/app/pool">Deposit or withdraw on Pool</Link>
      </p>
    </div>
  );
}

function LpForm({
  account,
  view,
  now,
  price,
  configData,
}: {
  account: UiWalletAccount;
  view: MarketView;
  now: bigint;
  price: bigint;
  configData: Uint8Array | null;
}) {
  const { network, rpc, snapshot, stale } = useChain();
  const m = view.market!;
  const data = view.data!;
  const tx = useTx(account);
  const permit = useWalletPermit(account.address, view);
  const gates = snapshot?.config ? marketGates(m, snapshot.config, now, gateBits(permit)) : null;
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  const [text, setText] = useState("");
  // Max withdraws the wallet's exact share count, not a value converted back to shares.
  const [all, setAll] = useState(false);
  const { lp, failed: lpFailed } = useLp(account.address, view, String(tx.settled));
  const { balances, refresh } = useBalances(account.address);
  useEffect(() => {
    if (tx.settled > 0) refresh();
  }, [tx.settled, refresh]);
  const shares = lp?.shares ?? 0n;
  // 06 §6.5: their value by the withdrawal formula (with the exit haircut while prints pend).
  const exitValue = useExitValue(data, shares, now);
  const locked = lp ? lp.lockUntil > now : false;

  const amount = parseUsdc(text);
  const bits = quoteBits(permit).permit;
  const quote = useMemo(() => {
    if (amount === null || amount <= 0n || !configData) return null;
    try {
      if (mode === "deposit") {
        const q = sharesForDeposit(data, configData, amount, now, bits);
        return { kind: "deposit" as const, out: q.shares, status: q.status };
      }
      // Withdraw by value: the shares worth `amount` at the share price, at most the wallet's.
      const want = all ? shares : price > 0n ? (amount * WAD) / price : 0n;
      const s = want > shares ? shares : want;
      const q = amountForShares(data, s, now);
      return {
        kind: "withdraw" as const,
        shares: s,
        out: q.amount,
        status: q.status,
        pending: q.pending,
        haircut: q.haircut,
      };
    } catch {
      return null;
    }
  }, [amount, mode, data, configData, now, price, shares, all, bits]);

  // Invite-only (06 §6.5) is said whether or not an amount is entered; so is a failed permit read.
  const blocked =
    mode !== "deposit"
      ? null
      : gates?.deposit === INVITE_ONLY
        ? INVITE_ONLY
        : gates?.deposit
          ? null
          : permitWait(permit, "deposit");

  const problem = (() => {
    if (amount === null && text.trim() !== "") return "Enter an amount in USDC.";
    if (!quote || blocked !== null) return null;
    if (mode === "deposit" && balances?.usdcAtoms !== undefined && amount !== null) {
      if ((balances.usdcAtoms ?? 0n) < amount) {
        return "More than your test USDC. Use the faucet on the Wallet page.";
      }
    }
    if (mode === "withdraw" && shares === 0n) return "You have no shares in this pool.";
    if (mode === "withdraw" && locked) return `Locked until ${stamp(Number(lp!.lockUntil))}.`;
    const g = mode === "deposit" ? gates?.deposit : gates?.withdraw;
    if (g && g !== "held") return g;
    if (quote.status !== 0) return explainCode(quote.status - 1).text;
    return null;
  })();
  const hold = useHold(mode === "withdraw" && quote ? (gates?.withdraw ?? null) : null, now);

  const submit = (maxPending = 0) =>
    tx.run(
      async (signer) => {
        if (!network || !rpc || !quote || amount === null) throw new Error("nothing to send");
        const accounts = await marketAccounts(network, view.address, m.phoenixMarket);
        const owner = account.address as Address;
        const ownerUsdc = await associatedTokenAddress(owner, network.usdcMint);
        const p = pending(m, now);
        if (quote.kind === "deposit") {
          // The permit as read now: passed only when it exists (09 §9.2 `[permit]`).
          const pr = permit.needed
            ? await readPermit(rpc, network.programId, view.address, owner)
            : null;
          return {
            pending: p,
            instructions: [
              await buildDeposit(
                accounts,
                m,
                pr && { address: pr.address, exists: pr.bits !== null },
                {
                  owner,
                  ownerUsdc,
                  amount,
                  minShares: minShares(quote.out),
                },
              ),
            ],
          };
        }
        return {
          pending: p,
          instructions: [
            await getCreateAssociatedTokenIdempotentInstructionAsync({
              payer: signer,
              owner,
              mint: network.usdcMint,
            }),
            await withdrawLiquidity(accounts, {
              owner,
              ownerUsdc,
              shares: quote.shares,
              minAmount: minAmount(quote.out),
              maxPending,
            }),
          ],
        };
      },
      `${mode === "deposit" ? "Deposit to" : "Withdraw from"} the ${view.symbol}-PERP pool`,
    );

  return (
    <>
      <section className={own.position} aria-label="Your position">
        <PositionStrip
          lp={lp}
          exitValue={exitValue}
          usdcAtoms={balances ? (balances.usdcAtoms ?? 0n) : null}
        />
      </section>

      <section className={own.formPanel} aria-label="Deposit or withdraw">
        <div className={own.mode} role="radiogroup" aria-label="Action">
          {(["deposit", "withdraw"] as const).map((k) => (
            <label key={k}>
              <input
                type="radio"
                name="lp-mode"
                checked={mode === k}
                onChange={() => {
                  setMode(k);
                  setAll(false);
                  tx.reset();
                }}
              />
              <span>{k === "deposit" ? "Deposit" : "Withdraw"}</span>
            </label>
          ))}
        </div>

        <label className={own.field}>
          <span className={own.fieldLabel}>
            {mode === "deposit" ? "Deposit" : "Withdraw value"}
          </span>
          <div className={`${styles.inputWrap} ${problem ? styles.invalid : ""}`}>
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setAll(false);
                if (tx.state.kind !== "busy") tx.reset();
              }}
              aria-invalid={problem ? true : undefined}
            />
            <span className={styles.unit}>USDC</span>
            {mode === "withdraw" && shares > 0n ? (
              <button
                type="button"
                className={own.max}
                onClick={() => {
                  setText(
                    usdc(exitValue?.amount ?? sharesValue(shares, price), 6).replace(/,/g, ""),
                  );
                  setAll(true);
                }}
              >
                Max
              </button>
            ) : null}
          </div>
        </label>

        <dl className={own.rows}>
          {quote && !problem ? (
            quote.kind === "deposit" ? (
              <div>
                <dt>You receive</dt>
                <dd className="num">{usdc(quote.out, 2)} shares</dd>
              </div>
            ) : (
              <>
                <div>
                  <dt>Shares redeemed</dt>
                  <dd className="num">{usdc(quote.shares, 2)}</dd>
                </div>
                <div>
                  <dt>You receive</dt>
                  <dd className="num">{usdc(quote.out)} USDC</dd>
                </div>
                <div>
                  <dt title="min_amount: the transaction fails rather than pay less.">
                    At least, or it does not go through
                  </dt>
                  <dd className="num">{usdc(minAmount(quote.out))} USDC</dd>
                </div>
              </>
            )
          ) : null}
          <div>
            <dt>Tolerance</dt>
            <dd className="num">0.10%</dd>
          </div>
        </dl>
        {mode === "deposit" ? (
          <p className={own.help}>
            A deposit restarts the 24-hour lock on all your shares in this pool.
          </p>
        ) : null}
        {problem ? <p className={styles.error}>{problem}</p> : null}
        {blocked !== null && blocked !== "reading" ? <p className={own.gate}>{blocked}</p> : null}

        <button
          type="button"
          className={own.submit}
          disabled={
            !quote ||
            problem !== null ||
            blocked !== null ||
            tx.busy ||
            hold.held ||
            stale ||
            lpFailed
          }
          onClick={() => submit()}
        >
          {tx.state.kind === "busy"
            ? PHASE_TEXT[tx.state.phase]
            : hold.held
              ? "Waiting for this hour's rate"
              : mode === "deposit"
                ? "Deposit"
                : "Withdraw"}
        </button>
        {hold.offer && quote?.kind === "withdraw" && problem === null ? (
          <div className={own.note}>
            <p>
              The rate has not landed after a minute. You can withdraw now at the worst case: the
              pending {gates!.pending === 1 ? "print is" : "prints are"} valued fully against the
              pool, which takes {usdc(quote.haircut)} USDC off the whole pool&rsquo;s exit value;
              your shares bear their part. You receive {usdc(quote.out)} USDC, and at least{" "}
              {usdc(minAmount(quote.out))} USDC or it does not go through.
            </p>
            <button
              type="button"
              className={own.offerBtn}
              disabled={tx.busy || stale || lpFailed}
              onClick={() => submit(gates!.pending)}
            >
              Withdraw now at the worst case
            </button>
          </div>
        ) : null}
        {lpFailed ? (
          <p className={styles.error} role="alert">
            Your pool position could not be read just now; the figures are the last read. Deposit
            and Withdraw are off until a read succeeds.
          </p>
        ) : null}
        <TxLine state={tx.state} />
      </section>
    </>
  );
}

export function TxLine({ state }: { state: ReturnType<typeof useTx>["state"] }) {
  if (state.kind === "done") {
    return (
      <p className={own.ok} role="status">
        Confirmed. <span className="mono">{state.result.signature.slice(0, 16)}…</span>
      </p>
    );
  }
  if (state.kind === "failed") {
    return (
      <p className={styles.error} role="alert">
        {state.failure.message}
      </p>
    );
  }
  return null;
}
