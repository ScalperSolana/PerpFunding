"use client";

import { useEffect, useState } from "react";
import type { PairsBody } from "@/lib/spread/cg";
import { parsePairs } from "@/lib/spread/pairsSchema";

/**
 * CoinGecko's legs from `/api/pairs`, validated, every 60 s. The server reads CoinGecko at most
 * every 5 minutes, so this poll never reaches CoinGecko. On a failure the last good answer stays.
 */
const POLL_MS = 60_000;
const FIRST_RETRY_MS = 3_000;

export function usePairs(initial: PairsBody | null): {
  data: PairsBody | null;
  error: string | null;
} {
  const [state, setState] = useState<{ data: PairsBody | null; error: string | null }>({
    data: initial,
    error: null,
  });
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const res = await fetch("/api/pairs", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = parsePairs(await res.json());
        if (alive) setState({ data, error: null });
      } catch (e) {
        if (alive) setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e) }));
      }
      if (alive) timer = setTimeout(() => void load(), POLL_MS);
    };
    const first = initial === null || !initial.coingecko.ok ? FIRST_RETRY_MS : POLL_MS;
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
