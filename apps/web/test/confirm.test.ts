import type { Rpc, Signature, SolanaRpcApi } from "@solana/kit";
import { describe, expect, it } from "vitest";
import { checkSignatureOnce, confirmSignature } from "../lib/client/tx";

type Status = { err: unknown; confirmationStatus: string } | null;

/** A fake RPC: `recent` is what the status cache says, `history` what a history search says. */
function fakeRpc(o: { recent: Status; history?: Status; height: bigint }) {
  const calls: boolean[] = [];
  const rpc = {
    getSignatureStatuses: (_: unknown, cfg?: { searchTransactionHistory?: boolean }) => ({
      send: async () => {
        calls.push(cfg?.searchTransactionHistory === true);
        return { value: [cfg?.searchTransactionHistory ? (o.history ?? null) : o.recent] };
      },
    }),
    getBlockHeight: () => ({ send: async () => o.height }),
  } as unknown as Rpc<SolanaRpcApi>;
  return { rpc, calls };
}

const SIG = "1".repeat(64) as Signature;

describe("confirmation runs to the blockhash's expiry (review M2)", () => {
  it("confirmed and failed are final", async () => {
    const ok = fakeRpc({ recent: { err: null, confirmationStatus: "confirmed" }, height: 0n });
    expect(await confirmSignature(ok.rpc, SIG, 100n)).toEqual({ kind: "confirmed" });
    const bad = fakeRpc({ recent: { err: { InstructionError: [0, { Custom: 1 }] }, confirmationStatus: "confirmed" }, height: 0n });
    expect((await confirmSignature(bad.rpc, SIG, 100n)).kind).toBe("failed");
  });
  it("past the last valid height, a landed transaction found in history is confirmed, not expired", async () => {
    const f = fakeRpc({ recent: null, history: { err: null, confirmationStatus: "finalized" }, height: 101n });
    expect(await confirmSignature(f.rpc, SIG, 100n)).toEqual({ kind: "confirmed" });
    expect(f.calls).toEqual([false, true]);
  });
  it("past the last valid height with nothing in two history searches, it can no longer land", async () => {
    const f = fakeRpc({ recent: null, history: null, height: 101n });
    expect(await confirmSignature(f.rpc, SIG, 100n, 300_000, 0)).toEqual({ kind: "expired" });
    // Two looks, so one lagging node cannot decide it (review 2, R2-L3).
    expect(f.calls).toEqual([false, true, true]);
  });
  it("with no known height (the wallet changed the blockhash), it never says expired (R2-M1)", async () => {
    const f = fakeRpc({ recent: null, history: null, height: 10_000n });
    expect(await confirmSignature(f.rpc, SIG, null, 1_500, 0)).toEqual({ kind: "unknown" });
    expect(f.calls.every((h) => !h)).toBe(true);
  });
  it("an error seen only at processed is not final (R2-L2)", async () => {
    const f = fakeRpc({ recent: { err: { InstructionError: [0, { Custom: 1 }] }, confirmationStatus: "processed" }, height: 0n });
    expect(await confirmSignature(f.rpc, SIG, 100n, 1_500, 0)).toEqual({ kind: "unknown" });
  });
  it("without an answer in time, the outcome is unknown", async () => {
    const f = fakeRpc({ recent: null, height: 0n });
    expect(await confirmSignature(f.rpc, SIG, 100n, 0)).toEqual({ kind: "unknown" });
  });
});

describe("the background check of an unknown transaction (verify 3, N2)", () => {
  it("searches the history even with no known height, so a landed one is found", async () => {
    const f = fakeRpc({ recent: null, history: { err: null, confirmationStatus: "finalized" }, height: 10_000n });
    expect(await checkSignatureOnce(f.rpc, SIG, null, 0)).toEqual({ kind: "confirmed" });
    expect(f.calls).toEqual([true]);
  });
  it("with no known height and nothing found, it stays unknown after one search", async () => {
    const f = fakeRpc({ recent: null, history: null, height: 10_000n });
    expect(await checkSignatureOnce(f.rpc, SIG, null, 0)).toEqual({ kind: "unknown" });
    expect(f.calls).toEqual([true]);
  });
  it("past a known height, two searches finding nothing mean it can no longer land", async () => {
    const f = fakeRpc({ recent: null, history: null, height: 101n });
    expect(await checkSignatureOnce(f.rpc, SIG, 100n, 0)).toEqual({ kind: "expired" });
    expect(f.calls).toEqual([true, true]);
  });
  it("before a known height, nothing found is still unknown", async () => {
    const f = fakeRpc({ recent: null, history: null, height: 99n });
    expect(await checkSignatureOnce(f.rpc, SIG, 100n, 0)).toEqual({ kind: "unknown" });
  });
});
