"use client";

import { useWalletAccountTransactionSigner } from "@solana/react";
import type { Instruction, TransactionSigner } from "@solana/kit";
import type { UiWalletAccount } from "@wallet-standard/react";
import { useCallback, useState } from "react";
import { useChain } from "@/lib/client/chain";
import { positionsChanged } from "@/lib/client/events";
import { beginSend, sendsHeld, usePending } from "@/lib/client/pending";
import { TxFailure, sendTransaction, type TxPhase, type TxResult } from "@/lib/client/tx";

export type TxState =
  | { kind: "idle" }
  | { kind: "busy"; phase: TxPhase }
  | { kind: "done"; result: TxResult }
  | { kind: "failed"; failure: TxFailure };

export const PHASE_TEXT: Record<TxPhase, string> = {
  building: "Preparing…",
  simulating: "Checking…",
  signing: "Approve in your wallet…",
  sending: "Sending…",
  confirming: "Confirming…",
};

/**
 * One transaction at a time from the connected account: `run` builds the instructions, then
 * simulates, signs, sends and confirms (lib/client/tx.ts), and re-reads the chain afterwards.
 * `busy` also covers a transaction of this wallet that is still confirming from another screen,
 * another market or before a reload (the page's pending store, R2-M2), so no screen offers a
 * second send while one is open. Mount only with a connected account (the signer hook needs one).
 */
export function useTx(account: UiWalletAccount) {
  const { network, rpc, refresh } = useChain();
  const chain = `solana:${network?.name ?? "devnet"}` as const;
  const signer = useWalletAccountTransactionSigner(account, chain);
  const [state, setState] = useState<TxState>({ kind: "idle" });
  // Counts settled transactions (any outcome): readers of the wallet's accounts depend on it.
  const [settled, setSettled] = useState(0);
  const pending = usePending();
  const held = network ? sendsHeld(pending, account.address, network.name) : false;

  const run = useCallback(
    async (
      build: (
        signer: TransactionSigner,
      ) => Promise<{ instructions: Instruction[]; pending: number }>,
      label?: string,
    ) => {
      if (!network || !rpc || held) return;
      // Page-wide from here, before the wallet's prompt; ended on any outcome (N4).
      const end = beginSend(account.address, network.name);
      setState({ kind: "busy", phase: "building" });
      try {
        const { instructions, pending } = await build(signer);
        const result = await sendTransaction({
          rpc,
          network,
          signer,
          instructions,
          pending,
          label,
          onPhase: (phase) => setState({ kind: "busy", phase }),
        });
        setState({ kind: "done", result });
        return result;
      } catch (e) {
        const failure =
          e instanceof TxFailure
            ? e
            : new TxFailure(e instanceof Error ? e.message : String(e), "network");
        setState({ kind: "failed", failure });
        return undefined;
      } finally {
        end();
        // Re-read after every outcome, not only success: after an unknown one the screen must
        // not keep the old shares or positions that invite a second send (review M2).
        setSettled((n) => n + 1);
        refresh();
        positionsChanged();
      }
    },
    [network, rpc, signer, refresh, held, account.address],
  );

  return {
    state,
    run,
    settled,
    reset: () => setState({ kind: "idle" }),
    busy: state.kind === "busy" || held,
    /** Another transaction of this wallet is confirming (the page-wide note says which). */
    held: held && state.kind !== "busy",
  };
}
