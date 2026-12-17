/**
 * Display helpers of the "Funding across venues" screen (/app/venues): which market to show
 * first, the divergence badge, the native-rate label, compact USD, and whether "Lock this rate"
 * can open the Trade ticket. Pure, for tests; no zod and no request, so client modules may import
 * it. Rates are WAD (1e18 = 100 %) from model.ts; prices, OI and basis are display decimals.
 */

import { marketState, type Market } from "@funding/sdk";
import { usdcFloor } from "@/lib/money";
import type { VenueMarketTable } from "./model";

// ---------------------------------------------------------------------------------------------
// Divergence

/**
 * The badge's threshold: |Phoenix − venue| above 0.001 % of notional per hour (1e-5 = 1e13 WAD),
 * about 8.76 % a year simple. A display threshold (06 §6.5 "Funding across venues"), not an alert: nothing is sent.
 */
export const DIVERGENCE_WAD = 10n ** 13n;

const abs = (x: bigint) => (x < 0n ? -x : x);

/** True when a gap (WAD per hour) is wider than the badge's threshold. Strictly above. */
export function diverges(gapPerHourWad: bigint): boolean {
  return abs(gapPerHourWad) > DIVERGENCE_WAD;
}

/** The widest |gap| of a market's quoted venues, WAD per hour, or null when none has a gap. */
export function widestGap(m: VenueMarketTable): bigint | null {
  let best: bigint | null = null;
  for (const v of m.venues) {
    if (v.status !== "quoted" || v.gapPerHourWad === null) continue;
    const g = abs(BigInt(v.gapPerHourWad));
    if (best === null || g > best) best = g;
  }
  return best;
}

/**
 * The market to show first: the one with the widest |gap| between Phoenix and any venue right
 * now (a quiet market, all at their baseline, shows almost no gap). Ties keep the list's order;
 * `fallback` when no market has a gap (CoinGecko or Phoenix unread). With `open` (the markets
 * that can be traded now), a market in it with a gap comes first, so the page does not open on
 * a market whose "Lock this rate" is still disabled.
 */
export function defaultMarket(
  markets: readonly VenueMarketTable[],
  fallback: string,
  open?: ReadonlySet<string>,
): string {
  const widest = (list: readonly VenueMarketTable[]): string | null => {
    let pick: string | null = null;
    let best = -1n;
    for (const m of list) {
      const g = widestGap(m);
      if (g !== null && g > best) {
        best = g;
        pick = m.symbol;
      }
    }
    return pick;
  };
  const tradeable =
    open && open.size > 0 ? widest(markets.filter((m) => open.has(m.symbol))) : null;
  return tradeable ?? widest(markets) ?? fallback;
}

/** How many quoted venues diverge from Phoenix in a market. */
export function divergingCount(m: VenueMarketTable): number {
  return m.venues.filter(
    (v) => v.status === "quoted" && v.gapPerHourWad !== null && diverges(BigInt(v.gapPerHourWad)),
  ).length;
}

// ---------------------------------------------------------------------------------------------
// Numbers as text

/**
 * A non-negative or negative decimal string rounded half away from zero to `dp` decimals, exact
 * (no float). "0.0012435601350151006", 6 → "0.001244".
 */
export function roundDecimal(s: string, dp: number): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new RangeError(`not a decimal: ${s}`);
  const [, sign, int, frac = ""] = m;
  const digits = BigInt(int! + frac.padEnd(dp, "0").slice(0, dp));
  const up = frac.length > dp && frac.charCodeAt(dp) >= 53; // next digit ≥ 5
  const v = (digits + (up ? 1n : 0n)).toString().padStart(dp + 1, "0");
  const out = dp === 0 ? v : `${v.slice(0, -dp)}.${v.slice(-dp)}`;
  return /^[0.]+$/.test(out) ? out : `${sign}${out}`;
}

/**
 * A venue's own rate as CoinGecko gives it, percent per its interval: at least 4 decimals so
 * "0.01" reads as the familiar "0.0100", at most 6 (rounded), trailing zeros past the fourth
 * dropped, with "−" for a negative. "0.00125" stays "0.00125". Anything not a plain decimal is
 * returned as it is.
 */
export function nativePercent(s: string): string {
  if (!/^-?\d+(\.\d+)?$/.test(s)) return s;
  const r = roundDecimal(s, 6);
  const [i = "", f = ""] = r.split(".");
  const out = `${i}.${f.replace(/0+$/, "").padEnd(4, "0")}`;
  // The typographic minus, as every other figure on the page (display only: the API stays ASCII).
  return out.startsWith("-") ? `−${out.slice(1)}` : out;
}

/** A funding interval in minutes as "8 h", "1 h" or "30 min". */
export function intervalLabel(minutes: number): string {
  return minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`;
}

const every = (minutes: number) =>
  minutes === 60
    ? "every hour"
    : minutes % 60 === 0
      ? `every ${minutes / 60} hours`
      : `every ${minutes} minutes`;

const list = (xs: readonly string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;

/**
 * The "Why per hour" sentence from the intervals the table actually uses (live, table or hourly;
 * an assumed interval is left out): "Phoenix, Hyperliquid, Pacifica and Backpack every hour;
 * Binance, Bybit and OKX every 8 hours (Binance every 4 hours for HYPE)". Each venue is listed
 * under its most common interval, with the symbols that differ in brackets. Null when no venue
 * row is quoted.
 */
export function intervalSentence(markets: readonly VenueMarketTable[]): string | null {
  // venue name → interval minutes → symbols, in the order the venues and markets appear.
  const byVenue = new Map<string, Map<number, string[]>>();
  for (const m of markets) {
    for (const v of m.venues) {
      if (v.status !== "quoted" || !v.interval.verified) continue;
      const per = byVenue.get(v.name) ?? new Map<number, string[]>();
      byVenue.set(v.name, per);
      per.set(v.interval.minutes, [...(per.get(v.interval.minutes) ?? []), m.symbol]);
    }
  }
  if (byVenue.size === 0) return null;
  const groups = new Map<number, string[]>([[60, ["Phoenix"]]]);
  const odd: string[] = [];
  for (const [name, per] of byVenue) {
    let main = 0;
    let most = -1;
    for (const [minutes, symbols] of per) {
      if (symbols.length > most) {
        most = symbols.length;
        main = minutes;
      }
    }
    groups.set(main, [...(groups.get(main) ?? []), name]);
    for (const [minutes, symbols] of per) {
      if (minutes !== main) odd.push(`${name} ${every(minutes)} for ${list(symbols)}`);
    }
  }
  const parts = [...groups].map(([minutes, names]) => `${list(names)} ${every(minutes)}`);
  return `${parts.join("; ")}${odd.length > 0 ? ` (${odd.join("; ")})` : ""}`;
}

/** "0.0100 % / 8 h" */
export function nativeLabel(nativePct: string, minutes: number): string {
  return `${nativePercent(nativePct)} % / ${intervalLabel(minutes)}`;
}

/**
 * A USD amount (display decimal) in short form: "$587.3 M", "$4.71 M", "$190.1 k", "$1.20 B".
 * CoinGecko's OI and prices are float64 display figures nothing computes with (model.ts), so a
 * `number` is used here only to round them for the screen; rates stay bigint.
 */
export function compactUsd(s: string): string {
  const x = Number(s);
  if (!Number.isFinite(x)) return "–";
  const a = Math.abs(x);
  const unit: [number, string][] = [
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "k"],
  ];
  for (const [n, u] of unit) {
    if (a >= n) {
      const v = x / n;
      return `$${Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2)} ${u}`;
    }
  }
  return `$${x.toFixed(0)}`;
}

/** A USD price (display decimal): 2 decimals from $1 up, 4 below. "$56.18", "$0.4312". */
export function usdPrice(s: string): string {
  const x = Number(s);
  if (!Number.isFinite(x)) return "–";
  const dp = Math.abs(x) >= 1 ? 2 : 4;
  return `$${x.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}

/** A signed percentage from a display decimal: "+0.0088%", "−0.1247%", "0.0000%". */
export function signedPercent(s: string, dp = 4): string {
  const r = roundDecimal(s, dp);
  if (/^[0.]+$/.test(r)) return `${r}%`;
  return r.startsWith("-") ? `−${r.slice(1)}%` : `+${r}%`;
}

// ---------------------------------------------------------------------------------------------
// "Lock this rate"

export type LockState =
  /** The ticket can open a position on this market: the link, with no side pre-filled. */
  | { kind: "open"; href: string }
  /** The network has not been read yet. */
  | { kind: "loading" }
  /** No link: the text says why, `sub` adds detail when there is one. */
  | { kind: "closed"; text: string; sub?: string };

/** What the app's chain read holds for one market (lib/client/chain.tsx). */
export interface LockInput {
  /** In the MVP scope (01 §1.2); HYPE is display only (Q50). */
  mvp: boolean;
  /** The network's name, or null before launch. */
  network: string | null;
  /** The chain read: null until the first answer. */
  chain: {
    now: bigint;
    /** The program's `Config` account; null when it does not exist on the network. */
    config: { flags: number } | null;
    /** The market's account on the network; null when it does not exist. */
    market: Market | null;
  } | null;
  /** The network has not answered for a while: the figures are old (`useChain().stale`). */
  stale: boolean;
  /** The latest chain read's error, if it failed. */
  error: string | null;
  /** The program's maths in the browser (`useChain().math`): the pool needs it. */
  math: "loading" | "ready" | "error";
  /**
   * The pool by the program's own code (`valuation`, `maxOpenNotional`), once the maths is
   * ready: `LP_NAV` and, at the ticket's default expiry, the largest notional that passes every
   * open check per side. A max is null when it was not computed (a print pending: the Fresh check
   * fails for every size until it lands, and the ticket holds the open itself).
   */
  pool: { nav: bigint; maxLong: bigint | null; maxShort: bigint | null } | null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const when = (t: number) => {
  const d = new Date(t * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
/** Whole USDC, rounded down, grouped: "100,000". */
const usdcWhole = (atoms: bigint) => usdcFloor(atoms, 0);

/**
 * Whether "Lock this rate" links to the Trade ticket for `symbol`. Enabled only when the network
 * answers, the market exists and takes new positions (state Fresh, or Late while the hour's print
 * lands, which the ticket itself handles), and its pool can take one: `LP_NAV` at least
 * `min_nav_to_open` (03 §3.6 check 10; every open is refused with `PoolBelowMinimum` below it)
 * and some size passing every open check on one side. In warm-up it says when trading should
 * open: the boundary of the last warm-up print, `genesis + warmupPrints` hours, applied a few
 * seconds to minutes after it. The ticket checks everything again before a signature.
 */
export function lockState(symbol: string, x: LockInput): LockState {
  if (!x.mvp) return { kind: "closed", text: "Not tradable", sub: "external history only" };
  if (x.network === null) return { kind: "closed", text: "Not tradable yet", sub: "pre-launch" };
  if (x.chain === null) {
    return x.error !== null
      ? { kind: "closed", text: "Not tradable now", sub: "the network is not answering" }
      : { kind: "loading" };
  }
  if (x.stale) {
    return {
      kind: "closed",
      text: "Not tradable now",
      sub: "the network is not answering; these figures may be old",
    };
  }
  if (x.chain.config === null) {
    return {
      kind: "closed",
      text: "Not tradable yet",
      sub: `PerpFunding is not set up on ${x.network}`,
    };
  }
  const m = x.chain.market;
  if (m === null) {
    return { kind: "closed", text: "Not tradable yet", sub: `no ${symbol} market on ${x.network}` };
  }
  const v = marketState(m, x.chain.config, x.chain.now);
  const min = m.params.minNavToOpen;
  const short = x.pool !== null && x.pool.nav < min;
  // Frozen, insolvent and sync-paused come first, as in `marketState`. Warm-up is read from the
  // account's status, not from the state name: `marketState` names a warm-up market "Late" while
  // the hour's print is pending, and that must not open the link.
  if (v.state === "Frozen") return { kind: "closed", text: "Not tradable", sub: "market frozen" };
  if (v.state === "Insolvent") {
    return { kind: "closed", text: "Not tradable", sub: "market insolvent" };
  }
  if (v.state === "SyncPaused") {
    return { kind: "closed", text: "Not tradable now", sub: "rate updates paused" };
  }
  if (m.status === "Warmup") {
    const pool = short ? ` · pool ${usdcWhole(x.pool!.nav)} of ${usdcWhole(min)} USDC needed` : "";
    if (m.lastK >= m.params.warmupPrints) {
      return {
        kind: "closed",
        text: "Warm-up complete, going live shortly",
        sub: `all ${m.params.warmupPrints} warm-up prints in${pool}`,
      };
    }
    const opens = Number(m.genesisBoundary) + 3600 * m.params.warmupPrints;
    return {
      kind: "closed",
      text: `Opens for trading about ${when(opens)}`,
      sub: `warm-up: ${m.lastK} of ${m.params.warmupPrints} prints${pool}`,
    };
  }
  if (v.opensPaused.length > 0) {
    return { kind: "closed", text: "Not tradable now", sub: "new positions paused" };
  }
  if (x.pool === null) {
    return x.math === "error"
      ? {
          kind: "closed",
          text: "Not tradable now",
          sub: "the program's maths did not load, so the pool cannot be checked",
        }
      : { kind: "loading" };
  }
  if (x.pool.nav === 0n) {
    return {
      kind: "closed",
      text: "No pool liquidity yet",
      sub: `opens need ${usdcWhole(min)} USDC in the pool`,
    };
  }
  if (short) {
    return {
      kind: "closed",
      text: `Pool below its opening minimum (${usdcWhole(x.pool.nav)} of ${usdcWhole(min)} USDC)`,
    };
  }
  if (x.pool.maxLong === 0n && x.pool.maxShort === 0n) {
    return {
      kind: "closed",
      text: "No room to open now",
      sub: "no size passes the program's open checks on either side",
    };
  }
  return { kind: "open", href: `/app/trade?market=${encodeURIComponent(symbol)}` };
}
