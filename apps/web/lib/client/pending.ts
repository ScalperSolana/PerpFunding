/**
 * The page's unsettled transactions (review 2, R2-M2): one store above every screen, so leaving
 * the screen or the market that sent a transaction does not forget it. Kept in `sessionStorage`
 * as a list, so a reload checks each one (PendingTxs) instead of inviting a second send.
 *
 * - `confirming`: sent, and its outcome is open. The wallet's sends are off while one exists
 *   (useTx), on every screen.
 * - `unknown`: the app could not tell whether it landed. Sends are allowed again, the note says
 *   it may still land, and PendingTxs keeps checking it.
 *
 * Module state, not React state: the confirmation loop of a send keeps running when the screen
 * that started it unmounts, and settles its entry here.
 */

import { useSyncExternalStore } from "react";

export interface PendingTx {
  signature: string;
  /** The fee payer: the wallet that sent it. */
  wallet: string;
  network: string;
  /** What it does, in words ("Open SOL-PERP"). */
  label: string;
  /** The signed transaction's last valid block height; null when the wallet changed the
   * blockhash when it signed, so the height is not known and "can no longer land" is never
   * claimed (R2-M1). */
  lastValidBlockHeight: string | null;
  at: number;
  state: "confirming" | "unknown";
}

export const PENDING_KEY = "perpfunding:pending-txs";
const EMPTY: readonly PendingTx[] = [];

let list: readonly PendingTx[] = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();
/** Signatures whose confirmation loop runs in this page; the others are checked by PendingTxs. */
const active = new Set<string>();
/** Sends being prepared or signed, by wallet and network (not kept across a reload): the hold
 * starts before the wallet's prompt, so a second screen cannot open a second prompt (N4). */
const signing = new Map<string, number>();
const signingKey = (wallet: string, network: string) => `${wallet}|${network}`;

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const v = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "[]") as unknown;
    if (Array.isArray(v)) list = v.filter((p): p is PendingTx => typeof p?.signature === "string");
  } catch {
    list = EMPTY;
  }
}

function set(next: readonly PendingTx[]) {
  list = next;
  try {
    if (next.length === 0) sessionStorage.removeItem(PENDING_KEY);
    else sessionStorage.setItem(PENDING_KEY, JSON.stringify(next));
  } catch {
    /* no storage: the reload check is skipped */
  }
  for (const l of listeners) l();
}

export function getPending(): readonly PendingTx[] {
  load();
  return list;
}

export function addPending(p: PendingTx): void {
  load();
  active.add(p.signature);
  set([...list.filter((x) => x.signature !== p.signature), p]);
}

export function markUnknown(signature: string): void {
  load();
  active.delete(signature);
  set(list.map((x) => (x.signature === signature ? { ...x, state: "unknown" } : x)));
}

/** What became of settled transactions, for the page-wide note (kept for this page only). */
export interface PendingNote {
  id: string;
  text: string;
}
let notes: readonly PendingNote[] = [];

/** Removes only this signature's entry, never another transaction's; `text` says what became of
 * it, shown page-wide, so a send that settles after its screen was left is still reported. */
export function settlePending(signature: string, text?: string): void {
  load();
  active.delete(signature);
  const had = list.find((x) => x.signature === signature);
  if (text && had)
    notes = [
      ...notes.filter((n) => n.id !== signature),
      { id: signature, text: `${had.label}: ${text}` },
    ];
  if (had) set(list.filter((x) => x.signature !== signature));
  else if (text) for (const l of listeners) l();
}

export function dismissNote(id: string): void {
  notes = notes.filter((n) => n.id !== id);
  for (const l of listeners) l();
}

const NO_NOTES: readonly PendingNote[] = [];
export function usePendingNotes(): readonly PendingNote[] {
  return useSyncExternalStore(
    subscribePending,
    () => notes,
    () => NO_NOTES,
  );
}

/** Claims an entry for a check by PendingTxs; false when a loop already confirms it. */
export function claimPending(signature: string): boolean {
  if (active.has(signature)) return false;
  active.add(signature);
  return true;
}

export function releasePending(signature: string): void {
  active.delete(signature);
}

export function subscribePending(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePending(): readonly PendingTx[] {
  return useSyncExternalStore(subscribePending, getPending, () => EMPTY);
}

/** Marks a send of `wallet` as started; the returned function ends it, on any outcome. */
export function beginSend(wallet: string, network: string): () => void {
  load();
  const k = signingKey(wallet, network);
  signing.set(k, (signing.get(k) ?? 0) + 1);
  // A new list object, so subscribers (useSyncExternalStore) re-render; the content is unchanged.
  list = list.slice();
  for (const l of listeners) l();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    const n = (signing.get(k) ?? 1) - 1;
    if (n > 0) signing.set(k, n);
    else signing.delete(k);
    list = list.slice();
    for (const l of listeners) l();
  };
}

/** True while a send of `wallet` on `network` is being signed or is confirming: its sends are off. */
export function sendsHeld(all: readonly PendingTx[], wallet: string, network: string): boolean {
  return (
    (signing.get(signingKey(wallet, network)) ?? 0) > 0 ||
    all.some((p) => p.wallet === wallet && p.network === network && p.state === "confirming")
  );
}

/** Test hook: forget the module state. */
export function resetPendingForTests(): void {
  list = EMPTY;
  notes = [];
  loaded = false;
  active.clear();
  signing.clear();
}
