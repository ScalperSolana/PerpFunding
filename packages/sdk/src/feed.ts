/**
 * Feed state derived from the `Market` account and the clock (04 §4.2, 03 §3.13), and the
 * split of a `PrintsApplied` event over its `n` prints (04 §4.4). The split is the program's
 * own arithmetic through [`fundingMath`], `crates/funding-math-wasm` (Q66, Q74); it throws
 * `MathUnavailable` until the module is installed.
 */

import { FREEZE_TIMEOUT_SECS, HOUR, PAUSE_FREEZE_TIMEOUT_SECS } from "./constants.ts";
import type { EventNamed } from "./events.ts";
import { fundingMath, type FeedParams, type FeedState, type FundingMath } from "./math.ts";

/** The fields of a `Market` the feed rules read. */
export interface FeedView {
  status: "Warmup" | "Live" | "Frozen";
  genesisBoundary: bigint;
  lastK: number;
  pauseSeen: number;
}

const floorDiv = (a: bigint, b: bigint) => {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
};

/** The last applied boundary: `genesis_boundary + 3600 × last_k` (04 §4.2). */
export function lastBoundary(m: Pick<FeedView, "genesisBoundary" | "lastK">): bigint {
  return m.genesisBoundary + HOUR * BigInt(m.lastK);
}

/**
 * Prints due and not applied at `now` (04 §4.2): 0 when frozen, otherwise
 * `max(0, floor((now − genesis_boundary) / 3600) − last_k)`.
 */
export function pending(
  m: Pick<FeedView, "status" | "genesisBoundary" | "lastK">,
  now: bigint,
): number {
  if (m.status === "Frozen") return 0;
  const p = floorDiv(now - m.genesisBoundary, HOUR) - BigInt(m.lastK);
  return p > 0n ? Number(p) : 0;
}

/** `i64::MAX`: [`freezeTime`] of a market that is already frozen. */
export const NEVER = (1n << 63n) - 1n;

/**
 * The earliest time `freeze_market` can succeed if no further print is applied (03 §3.13), and
 * [`NEVER`] for a market already frozen, as `funding_client::value::freeze_time` (R7-41):
 * `genesis_boundary + 3600 × (last_k + 1) + timeout`, the timeout 48 hours while a Phoenix pause
 * is recorded (`pause_seen`, 04 §4.10) and 24 hours otherwise. The program also takes the
 * shorter timeout when its own sync finds S3 failing or the Phoenix market Closed or Tombstoned,
 * which this view of the account cannot see.
 */
export function freezeTime(
  m: Pick<FeedView, "status" | "genesisBoundary" | "lastK" | "pauseSeen">,
): bigint {
  if (m.status === "Frozen") return NEVER;
  const timeout = m.pauseSeen !== 0 ? PAUSE_FREEZE_TIMEOUT_SECS : FREEZE_TIMEOUT_SECS;
  return m.genesisBoundary + HOUR * BigInt(m.lastK + 1) + timeout;
}

/** One print of a split. */
export interface SplitPrint {
  k: number;
  /** The print's boundary, `genesis_boundary + 3600 × k`. */
  boundary: bigint;
  raw: bigint;
  effective: bigint;
  indexAfter: bigint;
}

export interface SplitResult {
  prints: SplitPrint[];
  /** The feed state after the last print. */
  state: FeedState;
  /** Null when the recomputation equals the event's `first_k`, `index` and `anchor`. */
  mismatch: string | null;
}

/**
 * Recomputes the `n` prints of a `PrintsApplied` event from the feed state after the previous
 * event (04 §4.4 steps 5 and 6, §4.6): the even split of `raw_total` with the remainder on the
 * last print, the clamp to the cap, the index and the anchor. `mismatch` is set when the result
 * differs from the event's `index` or `anchor`, or the event does not start at `last_k + 1`;
 * an indexer then stops (06 §6.4).
 */
export function splitPrints(
  prev: { feed: FeedState; params: FeedParams; genesisBoundary: bigint },
  event: EventNamed<"PrintsApplied">["fields"],
  math: FundingMath = fundingMath(),
): SplitResult {
  const n = event.n;
  if (event.firstK !== prev.feed.lastK + 1) {
    return {
      prints: [],
      state: prev.feed,
      mismatch: `first_k ${event.firstK} after last_k ${prev.feed.lastK}`,
    };
  }
  const { base, last } = math.splitPrints(event.rawTotal, n);
  let st = prev.feed;
  const prints: SplitPrint[] = [];
  for (let j = 1; j <= n; j++) {
    const raw = j === n ? last : base;
    const r = math.applyPrint(st, raw, prev.params);
    st = r.state;
    prints.push({
      k: st.lastK,
      boundary: prev.genesisBoundary + HOUR * BigInt(st.lastK),
      raw,
      effective: r.eff,
      indexAfter: st.index,
    });
  }
  const problems: string[] = [];
  if (st.index !== event.index) problems.push(`index ${st.index} != event ${event.index}`);
  if (st.anchor !== event.anchor) problems.push(`anchor ${st.anchor} != event ${event.anchor}`);
  return { prints, state: st, mismatch: problems.length > 0 ? problems.join("; ") : null };
}
