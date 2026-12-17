import {
  isSolanaError,
  SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
} from "@solana/kit";

/**
 * What a failed `sendTransaction` call means (review M1). The RPC runs preflight before it
 * forwards a transaction, so:
 * - `preflight`: the node simulated it, refused it, and did not forward it. `err` is the
 *   transaction error in the RPC's JSON shape (`{"InstructionError":[i,{"Custom":n}]}` for a
 *   program error, or a name such as `"BlockhashNotFound"`), for the same explanation as a
 *   simulation failure; nothing was sent.
 * - `refused`: the proxy or the node answered with an error (an HTTP 4xx, or any JSON-RPC
 *   error): not forwarded either.
 * - `unknown`: no answer (timeout, network down, HTTP 5xx). The transaction may still land,
 *   so the caller polls until its blockhash expires.
 */
export type SendOutcome =
  | { kind: "preflight"; err: unknown; logs: readonly string[] }
  | { kind: "refused"; message: string }
  | { kind: "unknown" };

export function classifySendError(e: unknown): SendOutcome {
  if (isSolanaError(e, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE)) {
    const logs = (e.context as { logs?: readonly string[] | null }).logs ?? [];
    const cause = (e as { cause?: unknown }).cause;
    let err: unknown = cause instanceof Error ? cause.message : "PreflightFailure";
    if (isSolanaError(cause, SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM)) {
      err = { InstructionError: [cause.context.index, { Custom: cause.context.code }] };
    } else if (isSolanaError(cause, SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND)) {
      err = "BlockhashNotFound";
    }
    return { kind: "preflight", err, logs };
  }
  if (isSolanaError(e, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR)) {
    const status = e.context.statusCode;
    return status >= 400 && status < 500
      ? {
          kind: "refused",
          message:
            status === 429
              ? "Too many requests to the network. Wait a few seconds and try again."
              : `The network refused the transaction (HTTP ${status}).`,
        }
      : { kind: "unknown" };
  }
  // Any other JSON-RPC error is an answer from the node: it did not take the transaction.
  if (isSolanaError(e) && typeof e.context.__code === "number" && e.context.__code < 0) {
    return { kind: "refused", message: `The network refused the transaction: ${e.message}` };
  }
  return { kind: "unknown" };
}
