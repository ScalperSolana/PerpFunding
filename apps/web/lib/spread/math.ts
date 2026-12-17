/**
 * Spread markets, S1 (read-only): the rate mathematics of PF-SPREAD-001 §3, §4.5, §7.1 and §9, as
 * pure functions on `bigint`. No request, no clock, no float. Specified in 06 §6.5 "Spread
 * markets"; scope decision Q145.
 *
 * Units (PF-SPREAD-001 §3.1). A rate is a signed WAD fraction of notional per hour (1e18 = 100 %;
 * 0.0100 %/h = 1e14). Amounts are USDC atoms (6 decimals). Every conversion is exact or truncates
 * toward zero, and says which; nothing here returns a float.
 *
 * Canonical spread (§1.3, §3.3): d = r_Phoenix − r_Hyperliquid, in that order, always. Its sign is
 * never flipped to show the larger venue first.
 */

export const WAD = 10n ** 18n;
export const HOUR_S = 3600;
export const HOURS_PER_YEAR = 8760n;
/** Longest funding interval accepted by a conversion: one week. */
const MAX_INTERVAL_S = 7 * 86_400;

export class SpreadMathError extends Error {
  override name = "SpreadMathError";
}

// ---------------------------------------------------------------------------------------------
// Decimal strings

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * A decimal string as an integer scaled by 10^`decimals`, exactly. Throws when the string is not
 * a plain decimal (no exponent, no "+", no spaces) or carries more decimals than `decimals`
 * (non-zero digits would be lost; trailing zeros beyond are accepted).
 */
export function decimalToScaled(s: string, decimals: number): bigint {
  const m = DECIMAL.exec(s);
  if (!m) throw new SpreadMathError(`not a decimal: ${JSON.stringify(s)}`);
  let frac = m[3] ?? "";
  if (frac.length > decimals) {
    if (/[^0]/.test(frac.slice(decimals))) {
      throw new SpreadMathError(`more than ${decimals} decimals: ${s}`);
    }
    frac = frac.slice(0, decimals);
  }
  const v = BigInt(m[2]!) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
  return m[1] === "-" ? -v : v;
}

/** `v / 10^decimals` as a plain decimal string, exact, without trailing zeros. */
export function scaledToDecimal(v: bigint, decimals: number): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const scale = 10n ** BigInt(decimals);
  const int = (a / scale).toString();
  const frac = (a % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  const body = frac ? `${int}.${frac}` : int;
  return neg && a !== 0n ? `-${body}` : body;
}

function checkInterval(intervalSeconds: number): bigint {
  if (
    !Number.isSafeInteger(intervalSeconds) ||
    intervalSeconds <= 0 ||
    intervalSeconds > MAX_INTERVAL_S
  ) {
    throw new SpreadMathError(`bad funding interval ${intervalSeconds} s`);
  }
  return BigInt(intervalSeconds);
}

// ---------------------------------------------------------------------------------------------
// Normalising a source to WAD per hour (§3.2)

/**
 * A rate in percent per the venue's interval (CoinGecko's `funding_rate`, Phoenix's
 * `fundingRatePercentage`) as WAD per hour: pct × 10^16 × 3600 / interval_seconds. The percent is
 * taken exactly (at most 16 decimals, the WAD unit); the division truncates toward zero, a
 * remainder below 1 WAD unit. For an hourly venue the result is exact.
 */
export function pctPerIntervalToWadPerHour(pct: string, intervalSeconds: number): bigint {
  const iv = checkInterval(intervalSeconds);
  return (decimalToScaled(pct, 16) * 3600n) / iv;
}

/**
 * A rate as a fraction of notional per the venue's interval (Hyperliquid's `fundingRate`) as WAD
 * per hour: fraction × 10^18 × 3600 / interval_seconds. Exact up to 18 decimals; more is refused.
 */
export function fractionPerIntervalToWadPerHour(fraction: string, intervalSeconds: number): bigint {
  const iv = checkInterval(intervalSeconds);
  return (decimalToScaled(fraction, 18) * 3600n) / iv;
}

/** WAD per hour as percent per hour, an exact decimal string (for an API body). */
export const wadToPctString = (wad: bigint): string => scaledToDecimal(wad, 16);

// ---------------------------------------------------------------------------------------------
// Sign (§3.3)

/** A venue's own funding sign convention. Positive means the venue's longs pay its shorts. */
export type SignConvention = "longs_pay_positive" | "shorts_pay_positive";

/**
 * The venues' conventions. Phoenix: a long pays when the print is positive (05 §5.4, A3). Hyperliquid:
 * "if the funding rate is positive, longs pay shorts" (its docs, Funding). Both match the canonical
 * stream, so normalisation is the identity for this pair.
 */
export const SIGN_CONVENTION = {
  phoenix: "longs_pay_positive",
  hyperliquid: "longs_pay_positive",
} as const satisfies Record<string, SignConvention>;

/** A venue rate in the canonical convention: positive = longs pay shorts (§3.3). */
export function normalizeSign(wad: bigint, convention: SignConvention): bigint {
  return convention === "longs_pay_positive" ? wad : -wad;
}

// ---------------------------------------------------------------------------------------------
// The spread (§3.3, §7.1)

/** d = r_Phoenix − r_Hyperliquid, WAD per hour. */
export const spreadWad = (phoenixWad: bigint, hyperliquidWad: bigint): bigint =>
  phoenixWad - hyperliquidWad;

/** The simple annual equivalent: × 8,760, not compounded and not a forecast (§3.8). */
export const simpleApr = (hourlyWad: bigint): bigint => hourlyWad * HOURS_PER_YEAR;

export const abs = (x: bigint): bigint => (x < 0n ? -x : x);
export const sign = (x: bigint): -1n | 0n | 1n => (x > 0n ? 1n : x < 0n ? -1n : 0n);

/**
 * §7.1's cap check on one spread print: true when |d| is beyond `cap`. A flag only: S1 applies no
 * cap (no spread cap is configured; §8.3 sets it from a year of spread data before S2), and a
 * display never clips a print.
 */
export function beyondCap(d: bigint, cap: bigint): boolean {
  if (cap < 0n) throw new SpreadMathError("negative cap");
  return abs(d) > cap;
}

// ---------------------------------------------------------------------------------------------
// Same-boundary pairing (§4.5, §6.6, §7.1)

/** A settled hourly print of one leg. */
export interface LegPrint {
  /** The UTC hour boundary it settles, unix seconds, a multiple of 3600. */
  boundary: number;
  /** Canonical sign, WAD per hour. */
  wad: bigint;
  /** The source's own settlement time, unix seconds. */
  observedAt: number;
  /** Settled 300 s or more after its boundary (05 §5.7's window). Paired, and flagged. */
  late: boolean;
}

export type PendingReason =
  | "phoenix_missing"
  | "hyperliquid_missing"
  | "both_missing"
  | "phoenix_duplicate"
  | "hyperliquid_duplicate";

export type HourPair =
  | {
      boundary: number;
      status: "paired";
      phoenix: LegPrint;
      hyperliquid: LegPrint;
      /** d for this hour, WAD per hour. */
      spread: bigint;
    }
  | {
      boundary: number;
      status: "pending";
      reason: PendingReason;
      /** The leg that is in, when one is; null when missing or when two prints claim the hour. */
      phoenix: LegPrint | null;
      hyperliquid: LegPrint | null;
    };

/** Prints by boundary; a boundary with two or more prints maps to "duplicate". */
function byBoundary(prints: readonly LegPrint[]): Map<number, LegPrint | "duplicate"> {
  const out = new Map<number, LegPrint | "duplicate">();
  for (const p of prints) {
    if (p.boundary % HOUR_S !== 0) {
      throw new SpreadMathError(`boundary ${p.boundary} is not on the hour`);
    }
    out.set(p.boundary, out.has(p.boundary) ? "duplicate" : p);
  }
  return out;
}

/**
 * One row per UTC hour from `from` to `to` (inclusive, oldest first): "paired" when both legs have
 * exactly one settled print for that boundary, else "pending" with the reason. A missing leg is
 * never zero, never the previous hour and never interpolated; two prints for one hour are neither
 * summed nor chosen between (§4.5, §6.6, §7.1).
 */
export function pairHours(
  phoenix: readonly LegPrint[],
  hyperliquid: readonly LegPrint[],
  from: number,
  to: number,
): HourPair[] {
  if (from % HOUR_S !== 0 || to % HOUR_S !== 0 || to < from) {
    throw new SpreadMathError(`bad range ${from}..${to}`);
  }
  const p = byBoundary(phoenix);
  const h = byBoundary(hyperliquid);
  const out: HourPair[] = [];
  for (let b = from; b <= to; b += HOUR_S) {
    const a = p.get(b);
    const c = h.get(b);
    const legA = a === "duplicate" ? null : (a ?? null);
    const legB = c === "duplicate" ? null : (c ?? null);
    if (a === "duplicate" || c === "duplicate") {
      out.push({
        boundary: b,
        status: "pending",
        reason: a === "duplicate" ? "phoenix_duplicate" : "hyperliquid_duplicate",
        phoenix: legA,
        hyperliquid: legB,
      });
    } else if (legA && legB) {
      out.push({
        boundary: b,
        status: "paired",
        phoenix: legA,
        hyperliquid: legB,
        spread: spreadWad(legA.wad, legB.wad),
      });
    } else {
      out.push({
        boundary: b,
        status: "pending",
        reason: !legA && !legB ? "both_missing" : !legA ? "phoenix_missing" : "hyperliquid_missing",
        phoenix: legA,
        hyperliquid: legB,
      });
    }
  }
  return out;
}

/** The newest paired hour, or null. */
export function latestPaired(
  pairs: readonly HourPair[],
): Extract<HourPair, { status: "paired" }> | null {
  for (let i = pairs.length - 1; i >= 0; i--) {
    const x = pairs[i]!;
    if (x.status === "paired") return x;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Freshness (§4.6)

/** A settled print settles a few seconds after its boundary; 05 §5.7 allows 300 s. */
export const LEG_GRACE_S = 300;

export type LegFreshness =
  /** The print of the current hour's boundary is in. */
  | "current"
  /** The previous hour's print is the latest and the current one is inside the grace window. */
  | "awaiting"
  /** Anything older: not used for a current figure. */
  | "stale";

export const boundaryAt = (t: number): number => Math.floor(t / HOUR_S) * HOUR_S;

/** How current a leg's latest settled boundary is at `now` (§4.6: the exact expected boundary). */
export function legFreshness(lastBoundary: number | null, now: number): LegFreshness {
  if (lastBoundary === null) return "stale";
  const expected = boundaryAt(now);
  if (lastBoundary >= expected) return "current";
  if (lastBoundary === expected - HOUR_S && now - expected < LEG_GRACE_S) return "awaiting";
  return "stale";
}

/**
 * CoinGecko's snapshot is stale beyond 12 minutes: this server reads it at most every 5 minutes
 * and CoinGecko itself updates about every 5 (§4.6 prefers 7 minutes "based on measured update
 * cadence"; 7 would flag a good read between refreshes). Implementer choice, Q145 (b).
 */
export const COINGECKO_STALE_S = 720;

export const coingeckoStale = (snapshotAt: number | null, now: number): boolean =>
  snapshotAt === null || now - snapshotAt > COINGECKO_STALE_S;

// ---------------------------------------------------------------------------------------------
// Direction (§3.4, §3.5, §9.1)

export interface Direction {
  phoenix: "short" | "long";
  hyperliquid: "long" | "short";
  /** The spread swap side that offsets the pair's floating carry: s = −sign(d). */
  swap: "short_floating" | "long_floating";
}

/**
 * The truth table: short the higher-rate venue, long the lower. d > 0: SHORT Phoenix, LONG
 * Hyperliquid, Short Floating on the spread. d < 0: LONG Phoenix, SHORT Hyperliquid, Long
 * Floating. d = 0: no strategy (null).
 */
export function direction(d: bigint): Direction | null {
  if (d > 0n) return { phoenix: "short", hyperliquid: "long", swap: "short_floating" };
  if (d < 0n) return { phoenix: "long", hyperliquid: "short", swap: "long_floating" };
  return null;
}

/** The spread swap side as §3.5's s: +1 Long Floating, −1 Short Floating, 0 when d = 0. */
export const swapSide = (d: bigint): -1n | 0n | 1n => -sign(d) as -1n | 0n | 1n;

// ---------------------------------------------------------------------------------------------
// Cash flows (§3.4, §3.5, §9.2). Amounts in USDC atoms.

const divFloor = (a: bigint, b: bigint): bigint => {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
};
const divCeil = (a: bigint, b: bigint): bigint => -divFloor(-a, b);

/**
 * The perp pair's gross floating carry over `hours` at a constant spread d: N × |d| × H / WAD,
 * floored (§3.4, §3.7). At the current spread it is an indication only: d changes every hour.
 */
export function floatingCarry(notional: bigint, d: bigint, hours: bigint): bigint {
  if (notional < 0n || hours < 0n) throw new SpreadMathError("negative notional or hours");
  return divFloor(notional * abs(d) * hours, WAD);
}

/**
 * The spread swap's cash flow, positive when received: s × N × (d − f) × H / WAD, floored
 * (§3.5). `side` is s: +1 Long Floating, −1 Short Floating.
 */
export function swapCashflow(
  notional: bigint,
  side: 1n | -1n,
  d: bigint,
  fixed: bigint,
  hours: bigint,
): bigint {
  return divFloor(side * notional * (d - fixed) * hours, WAD);
}

/**
 * The locked cash flow of the three legs: sign(d_entry) × N × f × H / WAD, floored (§3.5,
 * §9.2 `gross_fixed_cashflow`). Negative when the strategy locks a payment, not a receipt.
 */
export function lockedCashflow(
  notional: bigint,
  dEntry: bigint,
  fixed: bigint,
  hours: bigint,
): bigint {
  return divFloor(sign(dEntry) * notional * fixed * hours, WAD);
}

// ---------------------------------------------------------------------------------------------
// Net model (§9.2)

/** Basis points as an integer scaled by 10^4 (1e4 = 1 bp), so 3.5 bps is 35,000. */
export const BPS_SCALE = 10_000n;
/** A plain number scaled by 10^4 (leverage "3" is 30,000). */
export const X_SCALE = 10_000n;

/** A fee of `bpsScaled` on `notional`, rounded up: costs round against the trader. */
export function bpsOf(notional: bigint, bpsScaled: bigint): bigint {
  if (bpsScaled < 0n) throw new SpreadMathError("negative bps");
  return divCeil(notional * bpsScaled, 10_000n * BPS_SCALE);
}

export interface NetInput {
  notional: bigint;
  hours: bigint;
  /**
   * The gross the strategy is computed on, USDC atoms: §9.2 `gross_fixed_cashflow` when a spread
   * quote exists, or the indicative floating carry when it does not (S1).
   */
  gross: bigint;
  /** Taker fee per fill, bps × 1e4, per venue. Entry and exit: two fills on each venue. */
  feeBps: { a: bigint; b: bigint };
  /** Slippage haircut per fill, bps × 1e4, on four fills (entry and exit on two venues). */
  slippageBps: bigint;
  /** §9.2 `spread_fees`: open + expected close, USDC atoms. Zero while no spread market exists. */
  spreadFees: bigint;
  /** §9.2 `other_costs`, USDC atoms. */
  otherCosts: bigint;
  /** Perp leverage per venue, × 1e4; the perp margin is N / leverage, rounded up. */
  leverage: { a: bigint; b: bigint };
  /** §9.2 `spread_swap_margin + execution_buffer`, USDC atoms. */
  extraCapital: bigint;
}

export interface NetResult {
  perpFees: bigint;
  slippage: bigint;
  costs: bigint;
  net: bigint;
  capital: bigint;
  /** net / capital × 8760 / H as a WAD fraction, truncated toward zero; null when undefined. */
  netAprOnCapital: bigint | null;
}

/** §9.2: net = gross − perp fees − spread fees − slippage − other costs; capital = the margins. */
export function netModel(x: NetInput): NetResult {
  if (x.notional < 0n || x.hours <= 0n) throw new SpreadMathError("notional ≥ 0 and hours > 0");
  if (x.leverage.a <= 0n || x.leverage.b <= 0n) {
    throw new SpreadMathError("leverage must be positive");
  }
  const perpFees = 2n * bpsOf(x.notional, x.feeBps.a) + 2n * bpsOf(x.notional, x.feeBps.b);
  const slippage = 4n * bpsOf(x.notional, x.slippageBps);
  const costs = perpFees + slippage + x.spreadFees + x.otherCosts;
  const net = x.gross - costs;
  const capital =
    divCeil(x.notional * X_SCALE, x.leverage.a) +
    divCeil(x.notional * X_SCALE, x.leverage.b) +
    x.extraCapital;
  const netAprOnCapital = capital > 0n ? (net * WAD * HOURS_PER_YEAR) / (capital * x.hours) : null;
  return { perpFees, slippage, costs, net, capital, netAprOnCapital };
}

/**
 * Hours of floating carry at a constant spread d needed to pay `costs`: ceil(costs × WAD /
 * (N × |d|)). Null when nothing accrues (d = 0 or N = 0).
 */
export function breakEvenHours(notional: bigint, d: bigint, costs: bigint): bigint | null {
  const perHourScaled = notional * abs(d);
  if (perHourScaled === 0n) return null;
  if (costs <= 0n) return 0n;
  return divCeil(costs * WAD, perHourScaled);
}
