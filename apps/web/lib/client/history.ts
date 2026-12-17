"use client";

import { parseHistory, printFromJson, type MarketHistory, type Print } from "@funding/feed-client";
import { useEffect, useMemo, useState } from "react";
import { useMarket } from "./funding";

export interface HistoryState {
  /** The market's 31-day history as last received, or null before the first load. */
  history: MarketHistory | null;
  /** Its prints, oldest first, or null when there are none to show. */
  prints: Print[] | null;
  /** The last load failed; `history` is the previous one, if any. */
  error: string | null;
}

/**
 * One market's 31 days of Phoenix prints from `/api/funding/history`. Loaded once per market, then
 * again only when the shared snapshot (polled every 30 s) shows a print newer than the history's
 * last. The server caches upstream; this never reaches Phoenix.
 */
export function useHistory(symbol: string, initial: MarketHistory | null): HistoryState {
  const [store, setStore] = useState<Record<string, MarketHistory>>(() =>
    initial ? { [initial.symbol]: initial } : {},
  );
  const [error, setError] = useState<string | null>(null);

  const snap = useMarket(symbol);
  const snapLast = snap?.ok ? snap.last.boundary : null;
  const cur = store[symbol];
  const curLast = cur?.ok ? (cur.prints.at(-1)?.boundary ?? null) : null;
  const stale =
    cur === undefined || (snapLast !== null && (curLast === null || snapLast > curLast));

  useEffect(() => {
    if (!stale) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/funding/history?symbol=${encodeURIComponent(symbol)}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const h = parseHistory(await res.json());
        if (!alive) return;
        setStore((s) => ({ ...s, [symbol]: h }));
        setError(null);
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    })();
    return () => {
      alive = false;
    };
  }, [symbol, stale, snapLast]);

  const prints = useMemo(
    () => (cur?.ok && cur.prints.length > 0 ? cur.prints.map(printFromJson) : null),
    [cur],
  );
  return { history: cur ?? null, prints, error };
}
