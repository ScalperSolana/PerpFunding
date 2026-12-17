/**
 * `MarketParams`, the fields of 03 §3.2 in that table's order, and their packed wire form:
 * no padding, `i128` as 16 bytes, 143 bytes in all (09 §9.2, Q39). The stored form inside the
 * `Market` account has padding and is read by `accounts.ts`.
 */

import { Reader, concat, writeLE } from "./bytes.ts";

export interface MarketParams {
  cap: bigint;
  warmupPrints: number;
  anchorStep: bigint;
  halfSpread: bigint;
  slope: bigint;
  refNotional: bigint;
  refPrints: number;
  openFeeBps: number;
  closeFeeBps: number;
  imBps: number;
  mmBps: number;
  minNotional: bigint;
  maxNotional: bigint;
  maxOi: bigint;
  bufferFloor: bigint;
  bufferBps: number;
  minNavToOpen: bigint;
  minDeposit: bigint;
  maxMarkAgeSlots: number;
  permissioned: number;
}

/** Field order and width of the packed form (03 §3.2 order). */
export const PARAMS_FIELDS = [
  ["cap", "i128"],
  ["warmupPrints", "u32"],
  ["anchorStep", "i128"],
  ["halfSpread", "i128"],
  ["slope", "i128"],
  ["refNotional", "u64"],
  ["refPrints", "u32"],
  ["openFeeBps", "u16"],
  ["closeFeeBps", "u16"],
  ["imBps", "u16"],
  ["mmBps", "u16"],
  ["minNotional", "u64"],
  ["maxNotional", "u64"],
  ["maxOi", "u64"],
  ["bufferFloor", "u64"],
  ["bufferBps", "u16"],
  ["minNavToOpen", "u64"],
  ["minDeposit", "u64"],
  ["maxMarkAgeSlots", "u32"],
  ["permissioned", "u8"],
] as const satisfies readonly (readonly [keyof MarketParams, string])[];

export const PACKED_PARAMS_LEN = 143;

const WIDTH = { u8: 1, u16: 2, u32: 4, u64: 8, i128: 16 } as const;

/** Reads a packed `MarketParams` from `r` (143 bytes). */
export function readPackedParams(r: Reader): MarketParams {
  const out: Record<string, number | bigint> = {};
  for (const [k, t] of PARAMS_FIELDS) {
    out[k] =
      t === "i128"
        ? r.i128()
        : t === "u64"
          ? r.u64()
          : t === "u32"
            ? r.u32()
            : t === "u16"
              ? r.u16()
              : r.u8();
  }
  return out as unknown as MarketParams;
}

/** The packed form of `p` (143 bytes). */
export function packParams(p: MarketParams): Uint8Array {
  return concat(...PARAMS_FIELDS.map(([k, t]) => writeLE(BigInt(p[k]), WIDTH[t], t === "i128")));
}
