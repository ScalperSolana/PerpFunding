import { COMPUTE_BUDGET_PROGRAM, POSITION_LEN } from "@funding/sdk";
import { ASSOCIATED_TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import {
  address,
  appendTransactionMessageInstructions,
  blockhash,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import { describe, expect, it } from "vitest";
import {
  POSITION_OWNER_OFFSET,
  RateLimit,
  clientIp,
  extraPrograms,
  refusal,
  upstreamFor,
} from "../lib/server/rpcProxy";

const PROGRAM = "4w1XqfqKjV1sVotEqr5UL7n5TRhVMg49wnLYqoG3qxY5";
const rq = (method: string, params?: unknown[]) => ({ jsonrpc: "2.0", id: 1, method, params });

/** An unsigned transaction calling `programs`, base64 as the app sends it. */
const txCalling = (...programs: string[]) =>
  getBase64EncodedWireTransaction(
    compileTransaction(
      pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayer(address("11111111111111111111111111111112"), m),
        (m) =>
          setTransactionMessageLifetimeUsingBlockhash(
            { blockhash: blockhash("11111111111111111111111111111111"), lastValidBlockHeight: 0n },
            m,
          ),
        (m) =>
          appendTransactionMessageInstructions(
            programs.map((p) => ({ programAddress: address(p), accounts: [], data: new Uint8Array([1]) })),
            m,
          ),
      ),
    ),
  );

describe("/api/rpc allow-list (Q119)", () => {
  it("passes the app's reads and sends", () => {
    for (const m of ["getAccountInfo", "getLatestBlockhash"]) expect(refusal(rq(m, []), PROGRAM)).toBeNull();
    // Sends and simulations pass with a transaction the app builds (review L10).
    const tx = txCalling(COMPUTE_BUDGET_PROGRAM, ASSOCIATED_TOKEN_PROGRAM_ADDRESS, PROGRAM);
    for (const m of ["simulateTransaction", "sendTransaction"])
      expect(refusal(rq(m, [tx, { encoding: "base64" }]), PROGRAM)).toBeNull();
  });
  it("is not a relay for other programs (review L10)", () => {
    const system = "11111111111111111111111111111111";
    for (const m of ["simulateTransaction", "sendTransaction"]) {
      expect(refusal(rq(m, [txCalling(PROGRAM, system), { encoding: "base64" }]), PROGRAM)).toMatch(/only the funding/);
      expect(refusal(rq(m, [txCalling(COMPUTE_BUDGET_PROGRAM), { encoding: "base64" }]), PROGRAM)).toMatch(/must call/);
      expect(refusal(rq(m, [txCalling(PROGRAM)]), PROGRAM)).toMatch(/base64/);
      expect(refusal(rq(m, ["AAAA", { encoding: "base64" }]), PROGRAM)).toMatch(/not a transaction/);
      expect(refusal(rq(m, []), PROGRAM)).toMatch(/string/);
    }
  });
  it("passes a program a wallet adds only when the operator lists it", () => {
    const guard = "11111111111111111111111111111111";
    const tx = [txCalling(PROGRAM, guard), { encoding: "base64" }];
    expect(refusal(rq("sendTransaction", tx), PROGRAM)).toMatch(/only the funding/);
    expect(refusal(rq("sendTransaction", tx), PROGRAM, extraPrograms(` ${guard}, not-an-address`))).toBeNull();
    expect(extraPrograms(undefined).size).toBe(0);
  });
  it("refuses other methods, batches and malformed requests", () => {
    expect(refusal(rq("requestAirdrop", []), PROGRAM)).toMatch(/not allowed/);
    expect(refusal([rq("getSlot")], PROGRAM)).toMatch(/one request/);
    expect(refusal({ method: "getSlot" }, PROGRAM)).toMatch(/JSON-RPC/);
    expect(refusal(rq("getMultipleAccounts", [Array(33).fill(PROGRAM)]), PROGRAM)).toMatch(/32/);
  });
  it("passes getProgramAccounts only for the wallet's positions", () => {
    const ok = [
      PROGRAM,
      {
        filters: [
          { dataSize: POSITION_LEN },
          { memcmp: { offset: POSITION_OWNER_OFFSET, bytes: PROGRAM } },
        ],
      },
    ];
    expect(refusal(rq("getProgramAccounts", ok), PROGRAM)).toBeNull();
    expect(refusal(rq("getProgramAccounts", [PROGRAM, {}]), PROGRAM)).toMatch(/positions/);
    // An empty or partial owner would scan every position (review L10).
    for (const bytes of ["", "4w1X"]) {
      const f = [PROGRAM, { filters: [{ dataSize: POSITION_LEN }, { memcmp: { offset: POSITION_OWNER_OFFSET, bytes } }] }];
      expect(refusal(rq("getProgramAccounts", f), PROGRAM)).toMatch(/positions/);
    }
    expect(refusal(rq("getProgramAccounts", ["11111111111111111111111111111111", ok[1]]), PROGRAM)).toMatch(
      /funding program/,
    );
  });
  it("limits each client per window", () => {
    const l = new RateLimit(2, 1000);
    expect([l.take("a", 0), l.take("a", 1), l.take("a", 2), l.take("b", 2)]).toEqual([
      true,
      true,
      false,
      true,
    ]);
    expect(l.take("a", 1000)).toBe(true);
  });
  it("uses only a loopback upstream on localnet (Q118)", () => {
    const local = { name: "localnet" as const };
    expect(upstreamFor(local, undefined)).toBe("http://127.0.0.1:8899");
    expect(upstreamFor(local, "http://localhost:9000")).toBe("http://localhost:9000");
    expect(upstreamFor(local, "https://api.devnet.solana.com")).toBeNull();
    expect(upstreamFor({ name: "devnet" }, "https://rpc.example")).toBe("https://rpc.example");
    expect(upstreamFor({ name: "devnet" }, undefined)).toBeNull();
    expect(upstreamFor(null, "http://127.0.0.1:8899")).toBeNull();
  });
  it("keys rate limits on the address the reverse proxy saw, not the client's claim", () => {
    expect(clientIp(null)).toBe("local");
    expect(clientIp("203.0.113.9")).toBe("203.0.113.9");
    expect(clientIp("1.2.3.4, 203.0.113.9")).toBe("203.0.113.9");
    expect(clientIp("1.2.3.4, 203.0.113.9, 10.0.0.2", 2)).toBe("203.0.113.9");
  });
});
