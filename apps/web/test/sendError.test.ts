import {
  SolanaError,
  SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
} from "@solana/kit";
import { describe, expect, it } from "vitest";
import { classifySendError } from "../lib/client/sendError";
import { explainErr } from "../lib/client/tx";

const FUNDING = "4w1XqfqKjV1sVotEqr5UL7n5TRhVMg49wnLYqoG3qxY5";
const preflight = (cause: unknown, logs: string[] = []) =>
  new SolanaError(SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE, {
    accounts: null,
    logs,
    returnData: null,
    unitsConsumed: 0n,
    cause,
  } as never);

describe("a refused send is a definite answer (review M1)", () => {
  it("reads a program error from a preflight failure, for the requote path", () => {
    const logs = [`Program ${FUNDING} failed: custom program error: 0xc`];
    const o = classifySendError(preflight(new SolanaError(SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM, { code: 12, index: 1 }), logs));
    expect(o).toEqual({ kind: "preflight", err: { InstructionError: [1, { Custom: 12 }] }, logs });
    if (o.kind !== "preflight") throw new Error();
    const f = explainErr(o.err, o.logs, FUNDING, []);
    expect(f.program?.name).toBe("EpochMismatch");
    expect(f.program?.next).toBe("requote");
  });
  it("says an expired blockhash was not sent", () => {
    const o = classifySendError(preflight(new SolanaError(SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND)));
    expect(o.kind === "preflight" && o.err).toBe("BlockhashNotFound");
    if (o.kind !== "preflight") throw new Error();
    expect(explainErr(o.err, [], FUNDING, []).message).toMatch(/expired .* Nothing was sent/);
  });
  it("treats the proxy's 4xx as refused and a 5xx or a network error as unknown", () => {
    const http = (statusCode: number) =>
      new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, { headers: new Headers(), message: "x", statusCode });
    expect(classifySendError(http(429)).kind).toBe("refused");
    expect(classifySendError(http(403)).kind).toBe("refused");
    expect(classifySendError(http(502)).kind).toBe("unknown");
    expect(classifySendError(new TypeError("fetch failed")).kind).toBe("unknown");
  });
});

describe("a transaction that failed on the network does not say nothing was sent (review L3)", () => {
  it("says the fee was charged", () => {
    const err = { InstructionError: [0, { Custom: 9999 }] };
    expect(explainErr(err, [], FUNDING, [FUNDING]).message).toMatch(/Nothing was sent/);
    const sent = explainErr(err, [], FUNDING, [FUNDING], true).message;
    expect(sent).not.toMatch(/Nothing was sent/);
    expect(sent).toMatch(/fee was charged/);
  });
});
