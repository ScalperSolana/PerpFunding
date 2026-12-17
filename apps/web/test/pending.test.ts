import { beforeEach, describe, expect, it } from "vitest";
import {
  PENDING_KEY,
  addPending,
  beginSend,
  claimPending,
  getPending,
  markUnknown,
  resetPendingForTests,
  sendsHeld,
  settlePending,
  type PendingTx,
} from "../lib/client/pending";

const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.window = globalThis;
g.sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const tx = (signature: string, o: Partial<PendingTx> = {}): PendingTx => ({
  signature,
  wallet: "W1",
  network: "localnet",
  label: "Open SOL-PERP",
  lastValidBlockHeight: "100",
  at: 0,
  state: "confirming",
  ...o,
});

describe("the page's pending transactions (review 2, R2-M2)", () => {
  beforeEach(() => {
    store.clear();
    resetPendingForTests();
  });
  it("holds the wallet's sends while one confirms, on any screen", () => {
    addPending(tx("a"));
    expect(sendsHeld(getPending(), "W1", "localnet")).toBe(true);
    expect(sendsHeld(getPending(), "W2", "localnet")).toBe(false);
    markUnknown("a");
    expect(sendsHeld(getPending(), "W1", "localnet")).toBe(false);
    expect(getPending()[0]!.state).toBe("unknown");
  });
  it("keeps every transaction, and settling one never removes another", () => {
    addPending(tx("a"));
    addPending(tx("b"));
    settlePending("a");
    expect(getPending().map((p) => p.signature)).toEqual(["b"]);
  });
  it("survives a reload, and a reload's check claims what no running send confirms", () => {
    addPending(tx("a"));
    expect(claimPending("a")).toBe(false);
    resetPendingForTests();
    expect(JSON.parse(store.get(PENDING_KEY)!)).toHaveLength(1);
    expect(getPending().map((p) => p.signature)).toEqual(["a"]);
    expect(claimPending("a")).toBe(true);
    settlePending("a");
    expect(store.has(PENDING_KEY)).toBe(false);
  });
  it("holds the wallet's sends from the start of a send, before the wallet signs (verify 3, N4)", () => {
    const end = beginSend("W1", "localnet");
    expect(sendsHeld(getPending(), "W1", "localnet")).toBe(true);
    expect(sendsHeld(getPending(), "W2", "localnet")).toBe(false);
    end();
    end();
    expect(sendsHeld(getPending(), "W1", "localnet")).toBe(false);
  });
});
