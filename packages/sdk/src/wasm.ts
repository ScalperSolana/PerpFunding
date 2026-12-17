/**
 * `crates/funding-math-wasm` loaded with `WebAssembly.instantiate` (founder decisions on Q66 and
 * Q74, 2026-12-10): `funding-math` and the program's own rules, compiled for
 * `wasm32-unknown-unknown` with no bindings generator. The SDK's maths (`quote.ts`, `pool.ts`,
 * `position.ts`, `feed.ts`) runs through [`FundingWasm`], so the app, the indexer and the API
 * compute with the program's code.
 *
 * Ported from Opstra packages/sdk/src/preview.ts at commit
 * d6f02434e2d95b72ca5a013d55aed0829682cfac (ADR-0002, engineering-rules §9): loading with
 * `WebAssembly.instantiate`, copying through `alloc`/`dealloc`, unsigned pointers. The ABI is the
 * crate's: every value is a 16-byte little-endian two's-complement word, an optional value two
 * words `(has, value)`, account bytes a `(ptr, len)` pair; each call returns a status word
 * (`0` success, `1 + code` a program error of 09 §9.3, `1001` to `1003` a bare maths error,
 * `2000` a malformed request).
 */

import { ANCHOR_WINDOW } from "./constants.ts";
import { errorName, type ErrorName } from "./errors.ts";
import type { FeedParams, FeedState, FundingMath } from "./math.ts";

const WORD = 16;
const BAD_REQUEST = 2000;
/** A check the crate could not evaluate because a value it needs is missing. */
export const CHECK_SKIPPED = 3000;

/** A program error of 09 §9.3 the program's rules returned. */
export class FundingProgramError extends Error {
  override name = "FundingProgramError";
  readonly code: number;
  readonly error: ErrorName | null;
  constructor(code: number) {
    const error = errorName(code);
    super(`program error ${code} (${error ?? "unknown"})`);
    this.code = code;
    this.error = error;
  }
}

/** The error of a bare `funding-math` function. */
export type MathErrorKind = "Overflow" | "DivisorNotPositive" | "InvalidInput";

/** A `funding_math::MathError` from a bare maths function. */
export class FundingMathError extends Error {
  override name = "FundingMathError";
  readonly kind: MathErrorKind;
  constructor(kind: MathErrorKind) {
    super(`funding-math: ${kind}`);
    this.kind = kind;
  }
}

/** A side: `1` Long Floating, `-1` Short Floating. */
export type Side = 1 | -1;

/** `funding_math::curve::CurveInput` (03 §3.5). */
export interface CurveInput {
  anchor: bigint;
  slope: bigint;
  halfSpread: bigint;
  refNotional: bigint;
  refPrints: number;
  u: bigint;
  h: number;
  s: Side;
  q: bigint;
}

/** `funding_math::close::CloseInput` (03 §3.7). */
export interface CloseInput {
  s: Side;
  n: bigint;
  f: bigint;
  expiryK: number;
  lastK: number;
  pending: number;
  cap: bigint;
  anchor: bigint;
  slope: bigint;
  halfSpread: bigint;
  refNotional: bigint;
  refPrints: number;
  u: bigint;
}

/** `funding_math::pool::SeriesTerms`. */
export interface SeriesTerms {
  state: "Empty" | "Live" | "Sealed";
  expiryK: number;
  g: bigint;
  a: bigint;
  b: bigint;
  c: bigint;
  expiryIndex: bigint;
  gLong: bigint;
  bLong: bigint;
  cLong: bigint;
}

/** The pool's figures (03 §3.4, §3.11) after vesting at `now`. */
export interface Valuation {
  nav: bigint;
  cover: bigint;
  buffer: bigint;
  owedNow: bigint;
  haircut: bigint;
  pending: number;
  /** `lp_cash` after vesting. */
  lpCash: bigint;
  /** The fees vesting released at `now`. */
  vested: bigint;
}

/** The arguments of an open (09 §9.2 tag 17); the bounds are optional. */
export interface OpenQuoteArgs {
  side: Side;
  notional: bigint;
  expiryBoundary: bigint;
  /** Default: `im`. */
  margin?: bigint;
  limitRate?: bigint;
  maxFee?: bigint;
  /** Default: `last_k`. */
  expectedK?: number;
  /** The wallet's permit bits; absent when it holds no permit. */
  permit?: number;
}

/** The crate's `OpenReport`: one status per check of 03 §3.6 and the quote. */
export interface OpenReport {
  /** Checks 1 to 11: `0` passes, `1 + code` fails, [`CHECK_SKIPPED`] not evaluated. */
  checks: number[];
  expectedK: number;
  fixedRate: bigint | null;
  fee: bigint | null;
  lpFee: bigint | null;
  im: bigint | null;
  mm: bigint | null;
  expiryK: number | null;
}

/** The crate's early-close quote (03 §3.7). */
export interface CloseQuote {
  m: number;
  h: number;
  pnlFinal: bigint;
  pnlPending: bigint;
  fUnwind: bigint | null;
  pnlMtm: bigint;
  fee: bigint;
  payout: bigint;
  /** The payout with `f_unwind` moved against the owner by the tolerance. */
  minPayout: bigint;
}

/** A position's value on the applied prints (03 §3.3, §3.8). */
export interface PositionValue {
  pnlFinal: bigint;
  equity: bigint;
  mm: bigint;
  /** `equity − mm`, atoms. */
  room: bigint;
  /** The fewest further prints at the adverse cap after which `equity < mm`; null: none left. */
  worstCasePrints: bigint | null;
}

/** `withdraw_liquidity` of a share count (03 §3.11). */
export interface WithdrawQuote {
  amount: bigint;
  navExit: bigint;
  haircut: bigint;
  pending: number;
  /** `0` or `1 + code` of the first failing check. */
  status: number;
}

/** `deposit_liquidity` of an amount (03 §3.11). */
export interface DepositQuote {
  shares: bigint;
  nav: bigint;
  /** `0` or `1 + code` of the first failing check. */
  status: number;
}

interface Exports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  dealloc(ptr: number, len: number): void;
  [fn: string]: unknown;
}

type WordFn = (args: number, argsWords: number, out: number, outWords: number) => number;
type AccFn = (
  a0: number,
  l0: number,
  a1: number,
  l1: number,
  args: number,
  argsWords: number,
  out: number,
  outWords: number,
) => number;

type Word = bigint | number | boolean;

const FEED_WORDS = 6 + ANCHOR_WINDOW;
const SERIES_STATE = { Empty: 0n, Live: 1n, Sealed: 2n } as const;

function fail(status: number): never {
  if (status === BAD_REQUEST) throw new TypeError("funding-math-wasm: malformed request");
  if (status === 1001) throw new FundingMathError("Overflow");
  if (status === 1002) throw new FundingMathError("DivisorNotPositive");
  if (status === 1003) throw new FundingMathError("InvalidInput");
  if (status >= 1 && status < 1000) throw new FundingProgramError(status - 1);
  throw new Error(`funding-math-wasm: status ${status}`);
}

const opt = (has: bigint, v: bigint): bigint | null => (has === 1n ? v : null);
const num = (v: bigint): number => Number(v);
const optArg = (v: bigint | number | undefined): Word[] => (v === undefined ? [0, 0] : [1, v]);

function seriesWords(series: readonly SeriesTerms[]): Word[] {
  return series.flatMap((s) => [
    SERIES_STATE[s.state],
    s.expiryK,
    s.g,
    s.a,
    s.b,
    s.c,
    s.expiryIndex,
    s.gLong,
    s.bLong,
    s.cLong,
  ]);
}

/**
 * The ABI this SDK speaks: `fm_abi_version()` of crates/funding-math-wasm. `load` refuses a module
 * with another version (R7-23), so a stale build of other layouts is not used silently. The crate
 * bumps it whenever an export's words or meaning change.
 */
export const WASM_ABI_VERSION = 1;

const I128_MIN = -(1n << 127n);
const I128_MAX = (1n << 127n) - 1n;

/** The WebAssembly module, with a typed function per export. */
export class FundingWasm implements FundingMath {
  readonly #module: WebAssembly.Module;
  #x: Exports;
  #instances = 1;

  private constructor(module: WebAssembly.Module, x: Exports) {
    this.#module = module;
    this.#x = x;
  }

  /**
   * Compiles and instantiates the module from its bytes. The module has no imports. Throws if
   * its `fm_abi_version` is not [`WASM_ABI_VERSION`].
   */
  static async load(bytes: BufferSource): Promise<FundingWasm> {
    const module = await WebAssembly.compile(bytes);
    const instance = await WebAssembly.instantiate(module, {});
    const x = instance.exports as unknown as Exports;
    const v = x.fm_abi_version;
    const got = typeof v === "function" ? (v as () => number)() >>> 0 : null;
    if (got !== WASM_ABI_VERSION) {
      throw new Error(
        `funding-math-wasm: ABI version ${got ?? "missing"}, this SDK needs ${WASM_ABI_VERSION}`,
      );
    }
    return new FundingWasm(module, x);
  }

  /** How many instances have run: 1, plus one per trap recovered from. */
  get instances(): number {
    return this.#instances;
  }

  /**
   * Runs `f` on the current instance. A trap (`WebAssembly.RuntimeError`: a panic, an overflow
   * check) leaves the instance's memory and allocator in an unknown state, so the instance is
   * replaced by a fresh one of the same module before the error is rethrown (R7-23).
   */
  #guard<T>(f: (x: Exports) => T): T {
    const x = this.#x;
    try {
      return f(x);
    } catch (e) {
      if (e instanceof WebAssembly.RuntimeError && this.#x === x) {
        const instance = new WebAssembly.Instance(this.#module, {});
        this.#x = instance.exports as unknown as Exports;
        this.#instances++;
      }
      throw e;
    }
  }

  /**
   * Calls the export `name` with 32-bit integer arguments, for diagnostics and tests; traps are
   * recovered from as for every other call.
   */
  raw(name: string, ...args: number[]): number {
    return this.#guard((x) => {
      const f = x[name];
      if (typeof f !== "function") throw new TypeError(`funding-math-wasm has no ${name}`);
      return (f as (...a: number[]) => number)(...args);
    });
  }

  /** Copies `data` into a fresh buffer of `x`; returns its pointer. */
  static #put(x: Exports, data: Uint8Array): number {
    const p = x.alloc(data.length) >>> 0;
    new Uint8Array(x.memory.buffer, p, data.length).set(data);
    return p;
  }

  /** The words as 16-byte little-endian i128; throws `RangeError` outside i128 (R7-22). */
  static #words(ws: readonly Word[]): Uint8Array {
    const b = new Uint8Array(ws.length * WORD);
    const v = new DataView(b.buffer);
    ws.forEach((w, i) => {
      const n = typeof w === "boolean" ? (w ? 1n : 0n) : BigInt(w);
      if (n < I128_MIN || n > I128_MAX) {
        throw new RangeError(`funding-math-wasm: argument ${i} is outside i128: ${n}`);
      }
      const x = BigInt.asUintN(128, n);
      v.setBigUint64(i * WORD, BigInt.asUintN(64, x), true);
      v.setBigUint64(i * WORD + 8, x >> 64n, true);
    });
    return b;
  }

  #invoke(
    outWords: number,
    args: readonly Word[],
    accounts: readonly (Uint8Array | null)[],
    call: (x: Exports, args: number, out: number, acc: number[]) => number,
  ): bigint[] {
    const words = FundingWasm.#words(args);
    return this.#guard((x) => {
      const bufs: [number, number][] = [];
      let trapped = false;
      try {
        const a = FundingWasm.#put(x, words);
        bufs.push([a, args.length * WORD]);
        const out = x.alloc(outWords * WORD) >>> 0;
        bufs.push([out, outWords * WORD]);
        const acc: number[] = [];
        for (const d of accounts) {
          if (d === null || d.length === 0) {
            acc.push(0, 0);
            continue;
          }
          const p = FundingWasm.#put(x, d);
          bufs.push([p, d.length]);
          acc.push(p, d.length);
        }
        const status = call(x, a, out, acc) >>> 0;
        if (status !== 0) fail(status);
        // The memory may have grown during the call: view it afresh.
        const v = new DataView(x.memory.buffer, out, outWords * WORD);
        const r: bigint[] = [];
        for (let i = 0; i < outWords; i++) {
          const lo = v.getBigUint64(i * WORD, true);
          const hi = v.getBigUint64(i * WORD + 8, true);
          r.push(BigInt.asIntN(128, (hi << 64n) | lo));
        }
        return r;
      } catch (e) {
        trapped = e instanceof WebAssembly.RuntimeError;
        throw e;
      } finally {
        // After a trap the instance is replaced; its buffers go with it.
        if (!trapped) for (const [p, n] of bufs) x.dealloc(p, n);
      }
    });
  }

  /** A word function `fm_<name>` with `outWords` results. */
  call(name: string, args: readonly Word[], outWords: number): bigint[] {
    if (typeof this.#x[`fm_${name}`] !== "function") {
      throw new TypeError(`funding-math-wasm has no fm_${name}`);
    }
    return this.#invoke(outWords, args, [], (x, a, o) =>
      (x[`fm_${name}`] as WordFn)(a, args.length, o, outWords),
    );
  }

  /** An account function `fm_<name>` over up to two accounts' bytes. */
  callAccounts(
    name: string,
    acc0: Uint8Array,
    acc1: Uint8Array | null,
    args: readonly Word[],
    outWords: number,
  ): bigint[] {
    if (typeof this.#x[`fm_${name}`] !== "function") {
      throw new TypeError(`funding-math-wasm has no fm_${name}`);
    }
    return this.#invoke(outWords, args, [acc0, acc1], (x, a, o, acc) =>
      (x[`fm_${name}`] as AccFn)(
        acc[0] ?? 0,
        acc[1] ?? 0,
        acc[2] ?? 0,
        acc[3] ?? 0,
        a,
        args.length,
        o,
        outWords,
      ),
    );
  }

  #one(name: string, args: readonly Word[]): bigint {
    const [r] = this.call(name, args, 1);
    if (r === undefined) throw new Error("funding-math-wasm: no result");
    return r;
  }

  // ---- funding-math ------------------------------------------------------------------------

  divFloor(a: bigint, b: bigint): bigint {
    return this.#one("div_floor", [a, b]);
  }
  divCeil(a: bigint, b: bigint): bigint {
    return this.#one("div_ceil", [a, b]);
  }
  divTrunc(a: bigint, b: bigint): bigint {
    return this.#one("div_trunc", [a, b]);
  }
  /** `curve::quote` (03 §3.5). */
  quote(x: CurveInput): { y0: bigint; y1: bigint; avgU: bigint; quote: bigint } {
    const [y0 = 0n, y1 = 0n, avgU = 0n, quote = 0n] = this.call(
      "quote",
      [x.anchor, x.slope, x.halfSpread, x.refNotional, x.refPrints, x.u, x.h, x.s, x.q],
      4,
    );
    return { y0, y1, avgU, quote };
  }
  fee(n: bigint, bps: number): bigint {
    return this.#one("fee", [n, bps]);
  }
  requirement(notional: bigint, bps: number): bigint {
    return this.#one("requirement", [notional, bps]);
  }
  lpPart(fee: bigint): bigint {
    return this.#one("lp_part", [fee]);
  }
  vested(total: bigint, start: bigint, now: bigint): bigint {
    return this.#one("vested", [total, start, now]);
  }
  positionPnl(
    s: Side,
    n: bigint,
    f: bigint,
    indexOpen: bigint,
    kOpen: number,
    iEval: bigint,
    kEval: number,
  ): bigint {
    return this.#one("position_pnl", [s, n, f, indexOpen, kOpen, iEval, kEval]);
  }
  positionTerms(
    s: Side,
    n: bigint,
    f: bigint,
    indexOpen: bigint,
    kOpen: number,
  ): { a: bigint; b: bigint; c: bigint; g: bigint } {
    const [a = 0n, b = 0n, c = 0n, g = 0n] = this.call(
      "position_terms",
      [s, n, f, indexOpen, kOpen],
      4,
    );
    return { a, b, c, g };
  }
  seriesPnl(a: bigint, b: bigint, c: bigint, iEval: bigint, kEval: number): bigint {
    return this.#one("series_pnl", [a, b, c, iEval, kEval]);
  }
  seriesCover(hRem: number, cap: bigint, g: bigint, c: bigint): bigint {
    return this.#one("series_cover", [hRem, cap, g, c]);
  }
  closeMarks(x: CloseInput): {
    m: number;
    h: number;
    pnlPending: bigint;
    fUnwind: bigint | null;
    pnlMtm: bigint;
  } {
    const [m = 0n, h = 0n, pnlPending = 0n, has = 0n, fu = 0n, pnlMtm = 0n] = this.call(
      "close_marks",
      [
        x.s,
        x.n,
        x.f,
        x.expiryK,
        x.lastK,
        x.pending,
        x.cap,
        x.anchor,
        x.slope,
        x.halfSpread,
        x.refNotional,
        x.refPrints,
        x.u,
      ],
      6,
    );
    return { m: num(m), h: num(h), pnlPending, fUnwind: opt(has, fu), pnlMtm };
  }
  liquidationSplit(n: bigint, e: bigint): { reward: bigint; poolCut: bigint; claimable: bigint } {
    const [reward = 0n, poolCut = 0n, claimable = 0n] = this.call("liquidation_split", [n, e], 3);
    return { reward, poolCut, claimable };
  }
  nav(lpCash: bigint, userPnl: bigint, unfunded: bigint): bigint {
    return this.#one("nav", [lpCash, userPnl, unfunded]);
  }
  buffer(cover: bigint, floor: bigint, bps: number, openPositions: number | bigint): bigint {
    return this.#one("buffer", [cover, floor, bps, openPositions]);
  }
  sharesForDeposit(amount: bigint, totalShares: bigint, lpNav: bigint): bigint {
    return this.#one("shares_for_deposit", [amount, totalShares, lpNav]);
  }
  amountForShares(shares: bigint, totalShares: bigint, navExit: bigint): bigint {
    return this.#one("amount_for_shares", [shares, totalShares, navExit]);
  }
  cover(series: readonly SeriesTerms[], lastK: number, cap: bigint, frozen: boolean): bigint {
    return this.#one("cover", [series.length, lastK, cap, frozen, ...seriesWords(series)]);
  }
  haircut(series: readonly SeriesTerms[], pending: number, lastK: number, cap: bigint): bigint {
    return this.#one("haircut", [series.length, pending, lastK, cap, ...seriesWords(series)]);
  }
  owedNow(series: readonly SeriesTerms[], lastK: number, index: bigint): bigint {
    return this.#one("owed_now", [series.length, lastK, index, ...seriesWords(series)]);
  }
  rawTotal(deltaCum: bigint, markTicks: bigint, tickSize: bigint): bigint {
    return this.#one("raw_total", [deltaCum, markTicks, tickSize]);
  }
  splitPrints(rawTotal: bigint, n: number): { base: bigint; last: bigint } {
    const [base = 0n, last = 0n] = this.call("split_prints", [rawTotal, n], 2);
    return { base, last };
  }
  applyPrint(st: FeedState, raw: bigint, p: FeedParams): { state: FeedState; eff: bigint } {
    if (st.ring.length !== ANCHOR_WINDOW) throw new RangeError("ring must hold 24 entries");
    const r = this.call(
      "apply_print",
      [
        st.lastK,
        st.index,
        st.anchor,
        ...st.ring,
        st.ringSum,
        st.ringPos,
        st.warmupSum,
        raw,
        p.cap,
        p.warmupPrints,
        p.anchorStep,
      ],
      1 + FEED_WORDS,
    );
    const w = (i: number) => r[i] ?? 0n;
    return {
      eff: w(0),
      state: {
        lastK: num(w(1)),
        index: w(2),
        anchor: w(3),
        ring: r.slice(4, 4 + ANCHOR_WINDOW),
        ringSum: w(4 + ANCHOR_WINDOW),
        ringPos: num(w(5 + ANCHOR_WINDOW)),
        warmupSum: w(6 + ANCHOR_WINDOW),
      },
    };
  }

  // ---- the program's rules on account bytes ------------------------------------------------

  /** The pool's figures at `now` (03 §3.4, §3.11), after vesting. */
  marketValuation(market: Uint8Array, now: bigint): Valuation {
    const [
      nav = 0n,
      cover = 0n,
      buffer = 0n,
      owedNow = 0n,
      haircut = 0n,
      p = 0n,
      cash = 0n,
      v = 0n,
    ] = this.callAccounts("market_valuation", market, null, [now], 8);
    return { nav, cover, buffer, owedNow, haircut, pending: num(p), lpCash: cash, vested: v };
  }

  /** The checks of 03 §3.6 and the quote, each check evaluated on its own. */
  openChecks(market: Uint8Array, config: Uint8Array, now: bigint, a: OpenQuoteArgs): OpenReport {
    const r = this.callAccounts(
      "open_checks",
      market,
      config,
      [
        now,
        a.side,
        a.notional,
        a.expiryBoundary,
        ...optArg(a.margin),
        ...optArg(a.limitRate),
        ...optArg(a.maxFee),
        ...optArg(a.expectedK),
        ...optArg(a.permit),
      ],
      11 + 1 + 12,
    );
    const w = (i: number) => r[i] ?? 0n;
    const o = (i: number) => opt(w(i), w(i + 1));
    const k = o(22);
    return {
      checks: r.slice(0, 11).map(num),
      expectedK: num(w(11)),
      fixedRate: o(12),
      fee: o(14),
      lpFee: o(16),
      im: o(18),
      mm: o(20),
      expiryK: k === null ? null : num(k),
    };
  }

  /** An early close at `now` (03 §3.7) and the payout at `tolerance` against the owner. */
  closeQuote(market: Uint8Array, position: Uint8Array, now: bigint, tolerance: bigint): CloseQuote {
    const r = this.callAccounts("close_quote", market, position, [now, tolerance], 10);
    const w = (i: number) => r[i] ?? 0n;
    return {
      m: num(w(0)),
      h: num(w(1)),
      pnlFinal: w(2),
      pnlPending: w(3),
      fUnwind: opt(w(4), w(5)),
      pnlMtm: w(6),
      fee: w(7),
      payout: w(8),
      minPayout: w(9),
    };
  }

  /** `settle_position` at `now` (03 §3.9): `pnl_final` and the funds left claimable. */
  settleQuote(
    market: Uint8Array,
    position: Uint8Array,
    now: bigint,
  ): { pnlFinal: bigint; funds: bigint } {
    const [pnlFinal = 0n, funds = 0n] = this.callAccounts(
      "settle_quote",
      market,
      position,
      [now],
      2,
    );
    return { pnlFinal, funds };
  }

  /** A position's value on the applied prints. */
  positionValue(market: Uint8Array, position: Uint8Array): PositionValue {
    const [pnlFinal = 0n, equity = 0n, mm = 0n, room = 0n, has = 0n, p = 0n] = this.callAccounts(
      "position_value",
      market,
      position,
      [],
      6,
    );
    return { pnlFinal, equity, mm, room, worstCasePrints: opt(has, p) };
  }

  /** `withdraw_liquidity` of `shares` at `now`. */
  withdrawQuote(market: Uint8Array, now: bigint, shares: bigint): WithdrawQuote {
    const [amount = 0n, navExit = 0n, haircut = 0n, p = 0n, s = 0n] = this.callAccounts(
      "withdraw_quote",
      market,
      null,
      [now, shares],
      5,
    );
    return { amount, navExit, haircut, pending: num(p), status: num(s) };
  }

  /** `deposit_liquidity` of `amount` at `now`. */
  depositQuote(
    market: Uint8Array,
    config: Uint8Array,
    now: bigint,
    amount: bigint,
    permit?: number,
  ): DepositQuote {
    const [shares = 0n, nav = 0n, s = 0n] = this.callAccounts(
      "deposit_quote",
      market,
      config,
      [now, amount, ...optArg(permit)],
      3,
    );
    return { shares, nav, status: num(s) };
  }

  /** A series slot's eval point (03 §3.3) and whether it is Live. */
  seriesEval(market: Uint8Array, slot: number): { kEval: number; iEval: bigint; live: boolean } {
    const [k = 0n, i = 0n, live = 0n] = this.callAccounts("series_eval", market, null, [slot], 3);
    return { kEval: num(k), iEval: i, live: live === 1n };
  }
}
