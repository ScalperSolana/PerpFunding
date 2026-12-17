"use client";

import { useEffect, useState } from "react";
import type { VenuesSnapshot } from "@/lib/venues/model";
import { parseVenues } from "@/lib/venues/schema";

/**
 * "Funding across venues" from `/api/venues`, validated (lib/venues/schema.ts), every 60 s. The
 * server's cache reads CoinGecko at most every 5 minutes, so this poll never reaches CoinGecko.
 * On a failure the last good answer stays and `error` says why.
 */
const POLL_MS = 60_000;
/** A first render without CoinGecko's figures (the server's first read still running): ask soon. */
const FIRST_RETRY_MS = 3_000;

export interface VenuesState {
  data: VenuesSnapshot | null;
  error: string | null;
}

export function useVenues(initial: VenuesSnapshot | null): VenuesState {
  const [state, setState] = useState<VenuesState>({ data: initial, error: null });
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const res = await fetch("/api/venues", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = parseVenues(await res.json());
        if (alive) setState({ data, error: null });
      } catch (e) {
        if (alive) setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e) }));
      }
      if (alive) timer = setTimeout(() => void load(), POLL_MS);
    };
    const first = initial === null ? 0 : initial.coingecko.ok ? POLL_MS : FIRST_RETRY_MS;
    timer = setTimeout(() => void load(), first);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // One poll loop per mount; `initial` is the server's first render only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return state;
}
