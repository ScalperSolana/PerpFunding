"use client";

import { parseSnapshot, type FundingSnapshot, type MarketFunding } from "@funding/feed-client";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/**
 * Phoenix funding for the configured markets, rendered on the server and refreshed from
 * `/api/funding` every 30 seconds. The server caches upstream; this poll never reaches Phoenix.
 */

const POLL_MS = 30_000;
/** After a first render without some market's prints: when to ask the server's cache again.
 * The server holds a failed read for 30 seconds (lib/server/funding.ts), so the last try is
 * after that. */
const RETRY_MS = [1_500, 5_000, 12_000, 34_000];

interface FundingState {
  snapshot: FundingSnapshot;
  /** The last refresh failed; `snapshot` is the previous one. */
  refreshError: string | null;
  /** The first render lacked a market and the quick retries are still running: a market
   * without prints is still loading, not yet unavailable. */
  retrying: boolean;
}

const Ctx = createContext<FundingState | null>(null);

export function FundingProvider({
  initial,
  children,
}: {
  initial: FundingSnapshot;
  children: ReactNode;
}) {
  const [state, setState] = useState<Omit<FundingState, "retrying">>({
    snapshot: initial,
    refreshError: null,
  });

  const [retrying, setRetrying] = useState(() => initial.markets.some((m) => !m.ok));

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch("/api/funding", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const snapshot = parseSnapshot(await res.json());
        if (alive) setState({ snapshot, refreshError: null });
        return snapshot.markets.every((m) => m.ok);
      } catch (e) {
        if (alive) setState((s) => ({ ...s, refreshError: (e as Error).message }));
        return false;
      }
    };
    // A cold server may not have Phoenix's history yet when it renders: ask again soon, a few
    // times, before the normal 30-second poll. This reads the server's cache (`/api/funding`),
    // which keeps its own request schedule to Phoenix, so it adds no request upstream.
    const retries: ReturnType<typeof setTimeout>[] = [];
    if (initial.markets.some((m) => !m.ok)) {
      let done = false;
      RETRY_MS.forEach((ms, i) =>
        retries.push(
          setTimeout(async () => {
            if (done) return;
            const ok = await tick();
            if (ok) done = true;
            if (alive && (ok || i === RETRY_MS.length - 1)) setRetrying(false);
          }, ms),
        ),
      );
    }
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
      retries.forEach(clearTimeout);
    };
  }, [initial]);

  const value = useMemo(() => ({ ...state, retrying }), [state, retrying]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useFunding(): FundingState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useFunding outside FundingProvider");
  return v;
}

export function useMarket(symbol: string): MarketFunding | undefined {
  return useFunding().snapshot.markets.find((m) => m.symbol === symbol);
}

/** The most recent Phoenix print across markets (they settle together), or null. */
export function useLatestPrint(): { boundary: number; ts: number } | null {
  const { snapshot } = useFunding();
  let best: { boundary: number; ts: number } | null = null;
  for (const m of snapshot.markets) {
    if (m.ok && (best === null || m.last.ts > best.ts)) {
      best = { boundary: m.last.boundary, ts: m.last.ts };
    }
  }
  return best;
}
