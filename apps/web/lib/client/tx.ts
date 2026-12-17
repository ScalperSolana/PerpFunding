/**
 * The one path every transaction takes (plan/P6-live.md §3; Q125, proposed 2026-12-10): build
 * with the SDK's instructions behind an explicit compute limit (06 §6.5 "Compute", no priority
 * fee on test networks, Q69), simulate unsigned before the wallet opens, sign with the wallet's
 * `solana:signTransaction`, send through the network's RPC, and poll until confirmed or the
 * signed transaction's last valid block height passes (then it can no longer land, and a retry
 * is safe; never claimed when the wallet changed the blockhash, review 2 R2-M1). A preflight
 * refusal at send time is a definite answer and is explained like a simulation failure (review
 * M1). While a send's outcome is open it is in the page's pending store (lib/client/pending.ts),
 * which holds the wallet's sends on every screen and survives a reload (R2-M2).
 */

import {
  computeBudget,
  cuLimitFor,
  parseLogs,
  type FundingEvent,
  type Network,
} from "@funding/sdk";
import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type Rpc,
  type Signature,
  type SolanaRpcApi,
  type TransactionSigner,
} from "@solana/kit";
import { explainFailure, type Explained } from "@/lib/copy/errors";
import { addPending, markUnknown, settlePending } from "@/lib/client/pending";
import { classifySendError } from "@/lib/client/sendError";

export type TxPhase = "building" | "simulating" | "signing" | "sending" | "confirming";

/** Why a transaction did not land, in words for the user. */
export class TxFailure extends Error {
  override name = "TxFailure";
  constructor(
    message: string,
    readonly kind: "program" | "rejected" | "unknown" | "network" | "expired",
    readonly program: Explained | null = null,
    readonly logs: readonly string[] = [],
  ) {
    super(message);
  }
}

export interface TxResult {
  signature: Signature;
  events: FundingEvent[];
}

export interface SendArgs {
  rpc: Rpc<SolanaRpcApi>;
  network: Network;
  signer: TransactionSigner;
  /** The program's instructions (plus, where needed, the idempotent create of the wallet's
   * USDC account, Q121). The compute budget is prepended here. */
  instructions: Instruction[];
  /** Pending prints of the market, for the compute limit of a syncing instruction. */
  pending: number;
  /** What the transaction does, for the pending note ("Open SOL-PERP"). */
  label?: string | undefined;
  onPhase?: (p: TxPhase) => void;
}

/** kit's value for a lifetime it could not know (the wallet changed the blockhash). */
const UNKNOWN_HEIGHT = 2n ** 63n;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Said of a transaction that was sent and failed on the network: its fee was paid. */
const ON_CHAIN = "It failed on the network: the network fee was charged, nothing else moved.";

export function explainErr(
  err: unknown,
  logs: readonly string[],
  programId: string,
  programs: readonly string[],
  sent = false,
): TxFailure {
  // Only a simulation or a preflight refusal can say "Nothing was sent" (review L3).
  const after = (text: string) =>
    sent ? `${text.replace(/\s*Nothing was sent\.$/, "")} ${ON_CHAIN}` : text;
  if (err === "BlockhashNotFound") {
    return new TxFailure(
      "The transaction expired while it waited for your approval. Nothing was sent. Try again.",
      "program",
      null,
      logs,
    );
  }
  const e = explainFailure(programId, err, logs, programs);
  if (e !== null)
    return new TxFailure(after(e.text), "program", e.name.includes(":") ? null : e, logs);
  const text = JSON.stringify(err, (_, v) => (typeof v === "bigint" ? v.toString() : v));
  if (/InsufficientFunds|insufficient lamports|0x1\b/.test(`${text} ${logs.join(" ")}`)) {
    return new TxFailure(
      after("Not enough SOL for fees, or not enough USDC. On the test network, use the faucet."),
      "program",
      null,
      logs,
    );
  }
  return new TxFailure(
    sent
      ? `The transaction failed (${text}). ${ON_CHAIN}`
      : `The transaction would fail (${text}). Nothing was sent.`,
    "program",
    null,
    logs,
  );
}

/** The transaction's compute limit: the SDK's limit of each of the program's instructions
 * (`cuLimitFor`, 09 §9.5), summed when a transaction carries two (settle and claim). */
async function limitFor(ixs: Instruction[], pending: number, network: Network): Promise<number> {
  let total = 0;
  for (const ix of ixs) {
    if (ix.programAddress === network.programId) {
      total += await cuLimitFor(ix, pending, network.programId);
    } else {
      total += 30_000; // the Associated Token program's idempotent create
    }
  }
  return Math.min(total, 1_400_000);
}

export async function sendTransaction(a: SendArgs): Promise<TxResult> {
  const { rpc, network, signer, pending, onPhase } = a;
  onPhase?.("building");
  const limit = await limitFor(a.instructions, pending, network);
  const ixs = [...computeBudget(limit), ...a.instructions];
  const programs = ixs.map((i) => i.programAddress as string);
  const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  );

  onPhase?.("simulating");
  const unsigned = getBase64EncodedWireTransaction(compileTransaction(message));
  const sim = await rpc
    .simulateTransaction(unsigned, {
      encoding: "base64",
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: "confirmed",
    })
    .send();
  if (sim.value.err)
    throw explainErr(sim.value.err, sim.value.logs ?? [], network.programId, programs);

  onPhase?.("signing");
  let signed;
  try {
    signed = await signTransactionMessageWithSigners(message);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new TxFailure(
      /reject|denied|cancel/i.test(msg)
        ? "Cancelled in your wallet. Nothing was sent."
        : `The wallet did not sign: ${msg}`,
      "rejected",
    );
  }
  const signature = getSignatureFromTransaction(signed);

  onPhase?.("sending");
  // The height of the transaction the wallet returned, not of the blockhash the app fetched: a
  // wallet may sign with a newer blockhash, and kit then cannot know the height (R2-M1).
  const life = (
    signed as { lifetimeConstraint?: { blockhash?: string; lastValidBlockHeight?: bigint } }
  ).lifetimeConstraint;
  const lastValid =
    life?.blockhash === blockhash.blockhash &&
    typeof life.lastValidBlockHeight === "bigint" &&
    life.lastValidBlockHeight < UNKNOWN_HEIGHT
      ? life.lastValidBlockHeight
      : null;
  addPending({
    signature,
    wallet: signer.address,
    network: network.name,
    label: a.label ?? "A transaction",
    lastValidBlockHeight: lastValid?.toString() ?? null,
    at: Date.now(),
    state: "confirming",
  });
  try {
    await rpc
      .sendTransaction(getBase64EncodedWireTransaction(signed), {
        encoding: "base64",
        preflightCommitment: "confirmed",
      })
      .send();
  } catch (e) {
    const o = classifySendError(e);
    if (o.kind === "preflight") {
      settlePending(signature);
      throw explainErr(o.err, o.logs, network.programId, programs);
    }
    if (o.kind === "refused") {
      settlePending(signature);
      throw new TxFailure(`${o.message} Nothing was sent.`, "network");
    }
    // No answer: the transaction may still land. Confirm until its blockhash expires.
  }

  onPhase?.("confirming");
  const r = await confirmSignature(rpc, signature, lastValid);
  if (r.kind === "unknown") markUnknown(signature);
  else settlePending(signature, OUTCOME[r.kind]);
  if (r.kind === "failed") {
    throw explainErr(r.err, await logsOf(rpc, signature), network.programId, programs, true);
  }
  if (r.kind === "expired") {
    throw new TxFailure(
      "This transaction did not land, and it can no longer land: its blockhash expired. Nothing moved. It is safe to try again.",
      "expired",
    );
  }
  if (r.kind === "unknown") {
    throw new TxFailure(UNKNOWN_TEXT, "unknown");
  }
  const events = parseLogs(network.programId, await logsOf(rpc, signature)).events;
  return { signature, events };
}

/** What became of a settled transaction, after its label in the page-wide note. */
export const OUTCOME = {
  confirmed: "landed.",
  failed: "failed on the network. Its fee was charged; nothing else moved.",
  expired: "did not land and can no longer land. It is safe to try again.",
} as const;

/** The outcome could not be told (no answer, or the height to wait for is not known). */
export const UNKNOWN_TEXT =
  "We could not confirm this transaction yet. It may still land: the app keeps checking it and says so here. Look at your balances and positions before trying again.";

/** The transaction's logs at `confirmed`, retried briefly while the node has not indexed it (L2). */
async function logsOf(rpc: Rpc<SolanaRpcApi>, signature: Signature): Promise<readonly string[]> {
  for (let i = 0; i < 6; i++) {
    const tx = await rpc
      .getTransaction(signature, {
        encoding: "json",
        maxSupportedTransactionVersion: 0,
        commitment: "confirmed",
      })
      .send()
      .catch(() => null);
    if (tx) return tx.meta?.logMessages ?? [];
    await sleep(500);
  }
  return [];
}

export type Confirmation =
  | { kind: "confirmed" }
  | { kind: "failed"; err: unknown }
  | { kind: "expired" }
  | { kind: "unknown" };

/**
 * Polls the signature every second until it is confirmed, or failed at `confirmed` (an error
 * seen only at `processed` may be on an abandoned fork, so it is not final: R2-L2), or the
 * cluster's block height passes `lastValidBlockHeight` and two history searches a few seconds
 * apart do not find it (`expired`: it can never land; two looks so one lagging node behind a
 * load balancer cannot decide it, R2-L3). With no known height it never says `expired`. Gives
 * up as `unknown` after `maxMs`.
 */
export async function confirmSignature(
  rpc: Rpc<SolanaRpcApi>,
  signature: Signature,
  lastValidBlockHeight: bigint | null,
  maxMs = 300_000,
  relookMs = 2_000,
): Promise<Confirmation> {
  const until = Date.now() + maxMs;
  // The recent-status cache covers about two minutes; the looks before saying a transaction
  // can no longer land search the history, so a landed one is never "expired".
  const status = (search = false) => lookStatus(rpc, signature, search);
  while (Date.now() < until) {
    const s = await status();
    if (s && s.kind !== "pending") return s;
    if (s && lastValidBlockHeight !== null) {
      const h = await rpc
        .getBlockHeight({ commitment: "confirmed" })
        .send()
        .catch(() => null);
      if (h !== null && h > lastValidBlockHeight) {
        const first = await status(true);
        if (first && first.kind !== "pending") return first;
        if (first) {
          await sleep(relookMs);
          const second = await status(true);
          if (second && second.kind !== "pending") return second;
          if (second) return { kind: "expired" };
        }
      }
    }
    await sleep(1_000);
  }
  return { kind: "unknown" };
}

/** One look at a signature: null when the RPC did not answer. */
async function lookStatus(
  rpc: Rpc<SolanaRpcApi>,
  signature: Signature,
  searchTransactionHistory: boolean,
) {
  const st = await rpc
    .getSignatureStatuses([signature], { searchTransactionHistory })
    .send()
    .catch(() => null);
  if (!st) return null;
  const s = st.value[0];
  const final = s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized");
  if (s?.err && final) return { kind: "failed", err: s.err } as const;
  if (final) return { kind: "confirmed" } as const;
  return { kind: "pending" } as const;
}

/**
 * The background check of an entry whose outcome is unknown (N2): one search of the history, so
 * a transaction that landed while the page was away is found even with no known height; and with
 * a known height that has passed, a second search `relookMs` later before saying `expired`.
 */
export async function checkSignatureOnce(
  rpc: Rpc<SolanaRpcApi>,
  signature: Signature,
  lastValidBlockHeight: bigint | null,
  relookMs = 2_000,
): Promise<Confirmation> {
  const first = await lookStatus(rpc, signature, true);
  if (!first) return { kind: "unknown" };
  if (first.kind !== "pending") return first;
  if (lastValidBlockHeight === null) return { kind: "unknown" };
  const h = await rpc
    .getBlockHeight({ commitment: "confirmed" })
    .send()
    .catch(() => null);
  if (h === null || h <= lastValidBlockHeight) return { kind: "unknown" };
  await sleep(relookMs);
  const second = await lookStatus(rpc, signature, true);
  if (second && second.kind !== "pending") return second;
  return second ? { kind: "expired" } : { kind: "unknown" };
}
