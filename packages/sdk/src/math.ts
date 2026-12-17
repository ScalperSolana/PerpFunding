/**
 * The protocol's maths, as the SDK calls it. Founder decisions of 2026-12-10 (open questions
 * Q66 and Q74): the SDK runs `crates/funding-math` and the program's rules compiled to
 * WebAssembly (`crates/funding-math-wasm`, loaded by [`FundingWasm`]), so the browser, the
 * indexer and the API compute with the program's own code. A caller loads the module once and
 * installs it with [`installFundingMath`] (Node: `loadFundingWasm` of `wasm-node.ts`); every
 * function that needs it throws [`MathUnavailable`] until then.
 *
 * [`FundingMath`] is the narrow part of the module the feed walk needs (names in camelCase,
 * `u32` and smaller as `number`, wider integers as `bigint`); a test may inject another
 * implementation of it where a function takes one (Q84).
 */

import type { FundingWasm } from "./wasm.ts";

/** `funding_math::feed::FeedState` (04 §4.2). */
export interface FeedState {
  index: bigint;
  anchor: bigint;
  /** The last 24 effective prints. */
  ring: readonly bigint[];
  ringSum: bigint;
  /** Next ring position to overwrite. */
  ringPos: number;
  warmupSum: bigint;
  lastK: number;
}

/** `funding_math::feed::FeedParams` (03 §3.2). */
export interface FeedParams {
  cap: bigint;
  warmupPrints: number;
  anchorStep: bigint;
}

export interface FundingMath {
  /** `funding_math::feed::split_prints` (04 §4.4 step 5). */
  splitPrints(rawTotal: bigint, n: number): { base: bigint; last: bigint };
  /**
   * `funding_math::feed::apply_print` (04 §4.4 step 6, §4.6): the state after one print and
   * that print's effective rate. `st` is not modified.
   */
  applyPrint(st: FeedState, raw: bigint, p: FeedParams): { state: FeedState; eff: bigint };
  /** `funding_math::fees::requirement` (03 §3.6): `im` or `mm` of a notional. */
  requirement(notional: bigint, bps: number): bigint;
}

/** No [`FundingWasm`] is installed. */
export class MathUnavailable extends Error {
  override name = "MathUnavailable";
}

let installed: FundingWasm | null = null;

/** Installs the module every SDK function uses; `null` uninstalls it. */
export function installFundingMath(m: FundingWasm | null): void {
  installed = m;
}

/** The installed module. Throws [`MathUnavailable`] when none is installed. */
export function fundingMath(): FundingWasm {
  if (installed === null) {
    throw new MathUnavailable(
      "funding-math is not loaded: load crates/funding-math-wasm and call installFundingMath",
    );
  }
  return installed;
}
