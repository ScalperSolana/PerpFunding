"use client";

import { useEffect, useState } from "react";
import {
  parseMarkets,
  parsePrints,
  type ApiMarketView,
  type ApiPrint,
  type ApiState,
} from "@/lib/marketsApi";
import { useChain } from "./chain";

/**
 * The funding API's market list and print history (06 §6.4), read through the app's read-only
 * `/api/v1` pass-through (plan/P6-live.md task 10). 06 §6.5 "RPC or API": averages, lists and
 * history come from the API; the feed badge and every number a user acts on stay on RPC. Only the
 * fields shown are validated, in lib/marketsApi.ts.
 */

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(`/api/v1/${path}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`the funding API answered ${res.status}`);
  return res.json();
}

/** Polls `every` ms while a network is configured; keeps the last good answer on a failure. */
function usePoll<T>(
  path: string | null,
  every: number,
  parse: (j: unknown) => { data: T; stale: boolean },
) {
  const { network } = useChain();
  const [state, setState] = useState<ApiState<T>>({ kind: "loading" });
  useEffect(() => {
    if (!network || path === null) return;
    let alive = true;
    setState({ kind: "loading" });
    const load = async () => {
      try {
        const { data, stale } = parse(await getJson(path));
        if (alive) setState({ kind: "ok", data, stale });
      } catch (e) {
        if (alive) setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
      }
    };
    void load();
    const t = setInterval(() => void load(), every);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // `parse` is a module-level function per caller; the path and the network decide a reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, path, every]);
  return state;
}

/** Every market's API view, every 30 s (the indexer polls every 30 s at its defaults). */
export function useApiMarkets(): ApiState<ApiMarketView[]> {
  return usePoll("markets", 30_000, parseMarkets);
}

/** One market's applied prints from `from` (unix seconds), every 60 s. */
export function useApiPrints(symbol: string | null, from: number): ApiState<ApiPrint[]> {
  return usePoll(
    symbol === null ? null : `markets/${encodeURIComponent(symbol)}/prints?from=${from}`,
    60_000,
    parsePrints,
  );
}
