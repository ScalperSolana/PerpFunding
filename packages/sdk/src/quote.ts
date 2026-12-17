/**
 * Trading quotes (03 §3.5 to §3.7, 06 §6.5 "Trade" and "Positions"), computed by the program's
 * own code in `crates/funding-math-wasm` on the accounts' bytes. No sync runs here: a quote is
 * for the feed as the last sync left it; when prints are pending, check 2 (Fresh) fails and the
 * app's transaction syncs first (06 §6.5).
 */

import { decodeMarket, type Market } from "./accounts.ts";
import { HOUR, MAX_TENOR_PRINTS, MIN_TENOR_PRINTS } from "./constants.ts";
import { errorName, type ErrorName } from "./errors.ts";
import { pending } from "./feed.ts";
import { DEFAULT_RATE_TOLERANCE } from "./tolerances.ts";
import { fundingMath } from "./math.ts";
import {
  CHECK_SKIPPED,
  FundingProgramError,
  type CloseQuote,
  type FundingWasm,
  type OpenQuoteArgs,
  type OpenReport,
  type Side,
} from "./wasm.ts";

/** Seconds in a day: an expiry boundary is 00:00 UTC (ADR-0004). */
const DAY = 86_400n;

/** The default rate tolerance of 06 §6.5 (tolerances.ts). */
export { DEFAULT_RATE_TOLERANCE };

/** The checks of 03 §3.6, by number. */
export const OPEN_CHECK_NAMES = [
  "MarketOpen",
  "Fresh",
  "ExpectedPrint",
  "Expiry",
  "Notional",
  "SeriesSlot",
  "Quote",
  "Fee",
  "Margin",
  "Pool",
  "Permit",
] as const;

/** One check of 03 §3.6. */
export interface OpenCheck {
  id: number;
  name: (typeof OPEN_CHECK_NAMES)[number];
  pass: boolean;
  /**
   * The error the program returns, `"Skipped"` when a value the check needs is missing, and
   * `"Custom(<code>)"` for a program error code this SDK does not name (a newer program).
   */
  error: ErrorName | "Skipped" | `Custom(${number})` | null;
}

/** An open's quote: what `open_position` would charge and record now. */
export interface OpenQuote {
  fixedRate: bigint;
  fee: bigint;
  /** The LP share of the fee (03 §3.10). */
  lpFee: bigint;
  im: bigint;
  mm: bigint;
  /** The `expected_k` to send. */
  expectedK: number;
}

/**
 * The expiry boundaries open to a new position (03 §3.6 item 4, ADR-0004, ADR-0005): 00:00 UTC
 * boundaries `MIN_TENOR_PRINTS` to `MAX_TENOR_PRINTS` hours after the print an open at `now`
 * starts from (`last_k + pending(now)`, the print a sync in the open's transaction reaches),
 * whose series has a slot (Live, or an Empty slot left).
 *
 * [`openChecks`] works on the stored accounts, without the sync, so its check 4 uses the stored
 * `last_k`. The two agree whenever nothing is pending; while prints are pending check 2 (Fresh)
 * fails anyway and this list is the one that holds after the sync (R7-41).
 */
export function validExpiries(market: Market, now: bigint): bigint[] {
  const k0 = BigInt(market.lastK + pending(market, now));
  const g = market.genesisBoundary;
  const first = g + HOUR * (k0 + MIN_TENOR_PRINTS);
  const last = g + HOUR * (k0 + MAX_TENOR_PRINTS);
  const free = market.series.some((s) => s.state === "Empty");
  const out: bigint[] = [];
  for (let b = ((first + DAY - 1n) / DAY) * DAY; b <= last; b += DAY) {
    if (b <= g) continue;
    const k = Number((b - g) / HOUR);
    const held = market.series.find((s) => s.state !== "Empty" && s.expiryK === k);
    if (held ? held.state === "Live" : free) out.push(b);
  }
  return out;
}

/** A check's status word as [`OpenCheck`]'s `error`: an unknown code is named by its number (R7-39). */
export function checkError(s: number): OpenCheck["error"] {
  if (s === 0) return null;
  if (s === CHECK_SKIPPED) return "Skipped";
  return errorName(s - 1) ?? `Custom(${s - 1})`;
}

/** The crate's report of an open at `now`. */
function report(
  market: Uint8Array,
  config: Uint8Array,
  args: OpenQuoteArgs,
  now: bigint,
  math: FundingWasm,
): OpenReport {
  return math.openChecks(market, config, now, args);
}

/** The checks of 03 §3.6 for `args` at `now`, each evaluated on its own. */
export function openChecks(
  market: Uint8Array,
  config: Uint8Array,
  args: OpenQuoteArgs,
  now: bigint,
  math: FundingWasm = fundingMath(),
): OpenCheck[] {
  return report(market, config, args, now, math).checks.map((s, i) => ({
    id: i + 1,
    name: OPEN_CHECK_NAMES[i] ?? "Permit",
    pass: s === 0,
    error: checkError(s),
  }));
}

/**
 * The quote of an open (03 §3.5, §3.6): the fixed rate, the fee and its LP share, `im`, `mm` and
 * the `expected_k` to send. Throws the program's error when no rate can be quoted (an invalid
 * expiry, no series slot, a curve overflow); the other checks are [`openChecks`]'.
 */
export function quoteOpen(
  market: Uint8Array,
  config: Uint8Array,
  args: OpenQuoteArgs,
  now: bigint,
  math: FundingWasm = fundingMath(),
): OpenQuote {
  const r = report(market, config, args, now, math);
  if (
    r.fixedRate === null ||
    r.fee === null ||
    r.lpFee === null ||
    r.im === null ||
    r.mm === null
  ) {
    const first = [r.checks[3], r.checks[5], r.checks[6], r.checks[7], r.checks[8]].find(
      (s) => s !== undefined && s !== 0 && s !== CHECK_SKIPPED,
    );
    throw first === undefined ? new Error("no quote") : new FundingProgramError(first - 1);
  }
  return {
    fixedRate: r.fixedRate,
    fee: r.fee,
    lpFee: r.lpFee,
    im: r.im,
    mm: r.mm,
    expectedK: r.expectedK,
  };
}

/** `limit_rate` at the rate tolerance (06 §6.5 "Trade"): Long `quote + tol`, Short `quote − tol`. */
export function limitRate(side: Side, quote: bigint, tolerance = DEFAULT_RATE_TOLERANCE): bigint {
  return side === 1 ? quote + tolerance : quote - tolerance;
}

/** Grid cells of [`maxOpenNotional`]'s first pass. */
export const MAX_NOTIONAL_GRID = 64;

/**
 * The largest notional, in atoms, for which every check of 03 §3.6 passes at `now` with the
 * default margin (`im`) and no caller bound; `0n` when none does. With `permit` omitted the
 * permit check (11) is not applied: the answer is then the largest for a wallet that holds the
 * permit, as the API, which has no wallet, reports it (R7-21).
 *
 * The passing sizes need not start at `min_notional`: in a skewed series small trades can quote
 * beyond the cap while larger ones do not (check 7). So the range `[min_notional,
 * min(max_notional, max_oi − gross_oi)]` is first sampled at [`MAX_NOTIONAL_GRID`] + 1 evenly
 * spaced sizes, and the largest passing sample's cell is then bisected (plan/P5.md task 10). A
 * passing interval narrower than one cell and between two samples can be missed.
 */
export function maxOpenNotional(
  market: Uint8Array,
  config: Uint8Array,
  a: { side: Side; expiryBoundary: bigint; permit?: number },
  now: bigint,
  math: FundingWasm = fundingMath(),
): bigint {
  const m = decodeMarket(market);
  const p = m.params;
  const room = p.maxOi > m.grossOi ? p.maxOi - m.grossOi : 0n;
  const lo0 = p.minNotional;
  const hi0 = p.maxNotional < room ? p.maxNotional : room;
  if (hi0 < lo0) return 0n;
  const PERMIT = OPEN_CHECK_NAMES.indexOf("Permit");
  const passes = (n: bigint) =>
    report(market, config, { ...a, notional: n }, now, math).checks.every(
      (s, i) => s === 0 || (i === PERMIT && a.permit === undefined),
    );
  const grid = BigInt(MAX_NOTIONAL_GRID);
  const samples: bigint[] = [];
  for (let i = 0n; i <= grid; i++) {
    const x = lo0 + ((hi0 - lo0) * i) / grid;
    if (samples[samples.length - 1] !== x) samples.push(x);
  }
  let best = -1;
  for (let i = samples.length - 1; i >= 0; i--) {
    if (passes(samples[i]!)) {
      best = i;
      break;
    }
  }
  if (best < 0) return 0n;
  // Invariant: passes(lo), and the next sample (if any) fails; the answer is in [lo, hi].
  let lo = samples[best]!;
  let hi = best + 1 < samples.length ? samples[best + 1]! - 1n : lo;
  while (lo < hi) {
    const mid = lo + (hi - lo + 1n) / 2n;
    if (passes(mid)) lo = mid;
    else hi = mid - 1n;
  }
  return lo;
}

/**
 * An early close at `now` (03 §3.7, §3.10, §3.12): `m`, `h`, `pnl_final`, `pnl_pending`,
 * `f_unwind`, `pnl_mtm`, the fee and the payout, as `close_position` computes them.
 */
export function quoteClose(
  market: Uint8Array,
  position: Uint8Array,
  now: bigint,
  math: FundingWasm = fundingMath(),
): Omit<CloseQuote, "minPayout"> {
  const { minPayout: _, ...q } = math.closeQuote(market, position, now, 0n);
  return q;
}

/**
 * `min_payout` of 06 §6.5 "Positions": the payout with `f_unwind` moved against the owner by the
 * rate tolerance (lower for a Long, higher for a Short), not below 0.
 */
export function minPayout(
  market: Uint8Array,
  position: Uint8Array,
  now: bigint,
  tolerance = DEFAULT_RATE_TOLERANCE,
  math: FundingWasm = fundingMath(),
): bigint {
  return math.closeQuote(market, position, now, tolerance).minPayout;
}

/**
 * What settling pays at `now` (03 §3.9, §3.12): `pnl_final` and the funds left claimable, no fee.
 * Throws `NotSettleable` unless the market is frozen or the position's series is sealed.
 */
export function quoteSettle(
  market: Uint8Array,
  position: Uint8Array,
  now: bigint,
  math: FundingWasm = fundingMath(),
): { pnlFinal: bigint; funds: bigint } {
  return math.settleQuote(market, position, now);
}
