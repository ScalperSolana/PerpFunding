"use client";

import {
  FundingWasm,
  acceptsGenesis,
  configAddress,
  decodeConfig,
  decodeMarket,
  installFundingMath,
  marketAddress,
  pending,
  type Config,
  type Market,
  type Network,
} from "@funding/sdk";
import { createSolanaRpc, type Address, type Rpc, type SolanaRpcApi } from "@solana/kit";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { NETWORK } from "@/lib/chain/network";
import { registerTestWallet } from "@/lib/client/demoWallet";
import { MARKETS } from "@/config/markets";

/**
 * The funding network as the browser sees it (plan/P6-live.md §3): the RPC through `/api/rpc`,
 * the program's maths (`funding_math_wasm.wasm`, Q74), the cluster's clock (the app never uses
 * the browser's clock for a feed state: on localnet the cluster's clock is moved on purpose), and
 * the markets' `Market` and `Config` accounts, polled every 5 seconds and every second while a
 * print is pending (Q126).
 */

export type MathState = "loading" | "ready" | "error";

export interface MarketView {
  symbol: string;
  address: Address;
  /** Null when the account does not exist on this network. */
  market: Market | null;
  /** The account's bytes, for the program's maths (pool, quotes). */
  data: Uint8Array | null;
}

export interface ChainSnapshot {
  /** The cluster's unix time and slot at the read. */
  now: bigint;
  slot: bigint;
  config: Config | null;
  configData: Uint8Array | null;
  markets: MarketView[];
}

interface ChainState {
  network: Network | null;
  rpc: Rpc<SolanaRpcApi> | null;
  math: MathState;
  mathError: string | null;
  snapshot: ChainSnapshot | null;
  error: string | null;
  /** The network has not answered for a while (an error, or no fresh read for 15 s): figures
   * are the last ones read, so screens grey them and disable every action (review M3). */
  stale: boolean;
  /** Re-reads now (after a transaction). */
  refresh: () => void;
}

const Ctx = createContext<ChainState | null>(null);
const CLOCK = "SysvarC1ock11111111111111111111111111111111" as Address;

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** A slot this far below the highest seen means the network was reset (about 7 minutes of slots). */
const SLOT_RESET = 1_000n;

export function ChainProvider({ children }: { children: ReactNode }) {
  const network = NETWORK;
  const [math, setMath] = useState<MathState>("loading");
  const [mathError, setMathError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<ChainSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const pendingRef = useRef(false);

  const rpc = useMemo(
    () =>
      network && typeof window !== "undefined"
        ? createSolanaRpc(`${window.location.origin}/api/rpc`)
        : null,
    [network],
  );

  // The test wallet on test networks only (Q117).
  useEffect(() => {
    if (network && (network.name === "localnet" || network.name === "devnet")) {
      registerTestWallet(`solana:${network.name}`);
    }
  }, [network]);

  // The program's maths in the browser.
  useEffect(() => {
    if (!network) return;
    let alive = true;
    (async () => {
      try {
        // Revalidated on every load (review L13): a cached module from before a deploy would
        // quote with old maths.
        const res = await fetch("/funding_math_wasm.wasm", { cache: "no-cache" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const wasm = await FundingWasm.load(await res.arrayBuffer());
        installFundingMath(wasm);
        if (alive) setMath("ready");
      } catch (e) {
        if (!alive) return;
        setMath("error");
        setMathError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [network]);

  // The cluster must be the configured network's (Q118 on localnet).
  const [genesisOk, setGenesisOk] = useState<boolean | null>(null);
  useEffect(() => {
    if (!network || !rpc) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    // Retried with backoff (review L1): one failed first request must not stop the app.
    const check = (attempt: number) =>
      rpc
        .getGenesisHash()
        .send()
        .then((g) => {
          if (!alive) return;
          // The loopback half of Q118 is enforced by the server: /api/rpc forwards a localnet
          // build only to a loopback upstream (upstreamFor). Here the genesis half: a localnet
          // build refuses mainnet's and devnet's hashes, a devnet build accepts only devnet's.
          const ok =
            network.name === "localnet"
              ? acceptsGenesis(network, g, "http://127.0.0.1")
              : acceptsGenesis(network, g, window.location.origin);
          setGenesisOk(ok);
          setError(ok ? null : `The network's genesis hash ${g} is not ${network.name}'s`);
        })
        .catch((e: unknown) => {
          if (!alive) return;
          setError(e instanceof Error ? e.message : String(e));
          timer = setTimeout(() => void check(attempt + 1), Math.min(30_000, 1_000 * 2 ** attempt));
        });
    void check(0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [network, rpc]);

  // Each polling loop's reads carry its generation; a read from an older loop that resolves
  // after a refresh is dropped instead of overwriting the newer snapshot (review L11).
  const genRef = useRef(0);
  const [readAt, setReadAt] = useState(0);
  // When the last good read really happened; `readAt` can carry the refocus grace.
  const [goodAt, setGoodAt] = useState(0);
  const readAtRef = useRef(0);
  readAtRef.current = readAt;
  // A read is good only when the network moved on: a stuck node answers with the same slot
  // and clock, which must not read as live (review 2, R2-L5).
  const lastSlotRef = useRef<bigint | null>(null);
  const read = useCallback(
    async (gen: number) => {
      if (!network || !rpc || genesisOk !== true) return;
      const config = await configAddress(network.programId);
      const markets = await Promise.all(
        MARKETS.filter((m) => m.assetId !== undefined).map(async (m) => ({
          symbol: m.symbol,
          address: await marketAddress(network.programId, m.assetId!),
        })),
      );
      const keys = [CLOCK, config, ...markets.map((m) => m.address)];
      // A read that hangs would stop the polling loop; it is abandoned after 10 s (R2-L5).
      const res = await rpc
        .getMultipleAccounts(keys, { encoding: "base64", commitment: "confirmed" })
        .send({ abortSignal: AbortSignal.timeout(10_000) });
      const [clockAcc, configAcc, ...marketAccs] = res.value;
      if (!clockAcc) throw new Error("no clock");
      const clock = b64(clockAcc.data[0]);
      const view = new DataView(clock.buffer);
      const snap: ChainSnapshot = {
        now: view.getBigInt64(32, true),
        slot: res.context.slot,
        config: configAcc ? decodeConfig(b64(configAcc.data[0])) : null,
        configData: configAcc ? b64(configAcc.data[0]) : null,
        markets: markets.map((m, i) => {
          const a = marketAccs[i];
          const data = a ? b64(a.data[0]) : null;
          return { ...m, market: data ? decodeMarket(data) : null, data };
        }),
      };
      if (gen !== genRef.current) return;
      pendingRef.current = snap.markets.some(
        (m) => m.market !== null && m.market.status !== "Frozen" && pending(m.market, snap.now) > 0,
      );
      setSnapshot(snap);
      setError(null);
      const prev = lastSlotRef.current;
      // A slot far below the last one is a reset test network: a fresh start, not a stuck node (N5).
      if (prev === null || snap.slot > prev || prev - snap.slot > SLOT_RESET) {
        lastSlotRef.current = snap.slot;
        const t = Date.now();
        setReadAt(t);
        setGoodAt(t);
      }
    },
    [network, rpc, genesisOk],
  );

  useEffect(() => {
    if (!network || genesisOk !== true) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const gen = ++genRef.current;
    const loop = async () => {
      try {
        await read(gen);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
      if (alive) timer = setTimeout(loop, pendingRef.current ? 1_000 : 5_000);
    };
    void loop();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [network, genesisOk, read, tick]);

  // Stale: no good read for 15 s (three polls); one failed poll is not enough.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!network) return;
    const id = setInterval(() => setClock(Date.now()), 2_000);
    // A hidden tab's timers are throttled, so its last read ages without a fault: on return,
    // read at once and give that read its 15 s before calling the figures stale.
    // Only a read that was fresh when the tab was hidden gets the grace: figures that were
    // already old stay stale until a new read (review 2, R2-L5).
    let hiddenAt = 0;
    const onVisible = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt - readAtRef.current <= 15_000) setReadAt((t) => Math.max(t, Date.now() - 5_000));
      setClock(Date.now());
      setTick((t) => t + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [network]);
  // Stale after 15 s with no good read; and at once when the latest read failed and the last good
  // one is older than that, so a tab back after a long absence gets no grace on old figures
  // (review 2 R2-L5, verify 3).
  const stale =
    snapshot !== null && (clock - readAt > 15_000 || (error !== null && clock - goodAt > 15_000));

  const value = useMemo<ChainState>(
    () => ({
      network,
      rpc,
      math,
      mathError,
      snapshot,
      error,
      stale,
      refresh: () => setTick((t) => t + 1),
    }),
    [network, rpc, math, mathError, snapshot, error, stale],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useChain(): ChainState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useChain outside ChainProvider");
  return v;
}

/** The market of `symbol` on the network, if the chain has been read. */
export function useMarketView(symbol: string): MarketView | null {
  const { snapshot } = useChain();
  return snapshot?.markets.find((m) => m.symbol === symbol) ?? null;
}
