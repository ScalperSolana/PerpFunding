/**
 * Account bytes at the layouts of spec 0.4.0 (09 §9.1), for the SDK's decoders and for
 * crates/funding-math-wasm, which loads them with the program's own `load`. Shared by the SDK,
 * indexer and API tests.
 */

import type { Address } from "@solana/kit";

import type { LpPosition, Market, Position } from "../src/accounts.ts";
import { addressBytes } from "../src/bytes.ts";
import { DISCRIMINATOR } from "../src/constants.ts";
import type { MarketParams } from "../src/params.ts";

const addrBytes = (a: Address): Uint8Array => addressBytes(a);

class W {
  readonly b: Uint8Array;
  readonly dv: DataView;
  constructor(n: number) {
    this.b = new Uint8Array(n);
    this.dv = new DataView(this.b.buffer);
  }
  u64(at: number, v: bigint) {
    this.dv.setBigUint64(at, v, true);
  }
  i64(at: number, v: bigint) {
    this.dv.setBigInt64(at, v, true);
  }
  i128(at: number, v: bigint) {
    const u = BigInt.asUintN(128, v);
    this.dv.setBigUint64(at, BigInt.asUintN(64, u), true);
    this.dv.setBigUint64(at + 8, u >> 64n, true);
  }
}

function writeParams(w: W, o: number, p: MarketParams) {
  w.i128(o, p.cap);
  w.dv.setUint32(o + 16, p.warmupPrints, true);
  w.i128(o + 24, p.anchorStep);
  w.i128(o + 40, p.halfSpread);
  w.i128(o + 56, p.slope);
  w.u64(o + 72, p.refNotional);
  w.dv.setUint32(o + 80, p.refPrints, true);
  [p.openFeeBps, p.closeFeeBps, p.imBps, p.mmBps].forEach((v, i) =>
    w.dv.setUint16(o + 84 + 2 * i, v, true),
  );
  [p.minNotional, p.maxNotional, p.maxOi, p.bufferFloor].forEach((v, i) =>
    w.u64(o + 96 + 8 * i, v),
  );
  w.dv.setUint16(o + 128, p.bufferBps, true);
  w.u64(o + 136, p.minNavToOpen);
  w.u64(o + 144, p.minDeposit);
  w.dv.setUint32(o + 152, p.maxMarkAgeSlots, true);
  w.b[o + 156] = p.permissioned;
}

const STATUS = { Warmup: 0, Live: 1, Frozen: 2 } as const;
const POS_STATUS = { Open: 1, Settled: 2, Liquidated: 3, Unfunded: 4 } as const;

/**
 * The account bytes of `m` at the `Market` layout of spec 0.4.0 (5,696 bytes; offsets of the
 * program's `layout_market` test), for the SDK's `decodeMarket`. Ring, fee buckets and series
 * not given are zero.
 */
export function marketBytes(m: Market): Uint8Array {
  const w = new W(5696);
  const b = w.b;
  b.set([DISCRIMINATOR.Market, 1, m.bump, STATUS[m.status], m.flags, ...m.vaultBumps], 0);
  w.dv.setInt8(9, m.baseLotDecimals);
  w.dv.setUint16(10, m.sourceSlot, true);
  w.dv.setUint32(12, m.assetId, true);
  b.set(new TextEncoder().encode(m.symbol), 16);
  b.set(addrBytes(m.phoenixMarket), 32);
  w.u64(64, m.tickSize);
  writeParams(w, 72, m.params);
  writeParams(w, 232, m.pendingParams);
  w.i64(392, m.paramsEta);
  w.i64(400, m.genesisBoundary);
  w.dv.setUint32(408, m.lastK, true);
  w.i64(416, m.srcCum);
  w.i128(424, m.index);
  w.i128(440, m.anchor);
  m.ring.forEach((v, i) => w.i128(456 + 16 * i, v));
  w.i128(840, m.ringSum);
  b[856] = m.ringPos;
  w.i128(864, m.warmupSum);
  w.u64(880, m.lastMark);
  w.u64(888, m.lastSyncSlot);
  w.i64(896, m.lastSyncTs);
  w.i64(904, m.frozenAt);
  b[912] = m.pauseSeen;
  w.u64(920, m.lpCash);
  w.u64(928, m.totalShares);
  w.u64(936, m.grossOi);
  w.dv.setUint32(944, m.openPositions, true);
  [
    m.marginTotal,
    m.claimableTotal,
    m.protocolFees,
    m.unvestedFees,
    m.badDebt,
    m.unfundedTotal,
  ].forEach((v, i) => w.u64(952 + 8 * i, v));
  m.feeBuckets.forEach((f, i) => {
    w.i64(1000 + 24 * i, f.start);
    w.u64(1008 + 24 * i, f.total);
    w.u64(1016 + 24 * i, f.vested);
  });
  m.series.forEach((x, i) => {
    const o = 1600 + 128 * i;
    b[o] = { Empty: 0, Live: 1, Sealed: 2 }[x.state];
    w.dv.setUint32(o + 4, x.expiryK, true);
    w.dv.setUint32(o + 8, x.count, true);
    w.u64(o + 16, x.g);
    w.i128(o + 24, x.a);
    w.i128(o + 40, x.b);
    w.i128(o + 56, x.c);
    w.i128(o + 72, x.expiryIndex);
    w.u64(o + 88, x.gLong);
    w.i128(o + 96, x.bLong);
    w.i128(o + 112, x.cLong);
  });
  return b;
}

/** The account bytes of `p` at the `Position` layout (184 bytes), for `decodePosition`. */
export function positionBytes(p: Position): Uint8Array {
  const w = new W(184);
  const b = w.b;
  b.set([DISCRIMINATOR.Position, 1, p.bump, POS_STATUS[p.status]], 0);
  w.dv.setInt8(4, p.side);
  w.dv.setUint16(6, p.closeFeeBps, true);
  b.set(addrBytes(p.market), 8);
  b.set(addrBytes(p.owner), 40);
  w.u64(72, p.nonce);
  w.u64(80, p.notional);
  w.i128(88, p.fixedRate);
  w.dv.setUint32(104, p.kOpen, true);
  w.dv.setUint32(108, p.expiryK, true);
  w.i128(112, p.indexOpen);
  [p.margin, p.im, p.mm, p.openFee, p.claimable, p.unfunded].forEach((v, i) =>
    w.u64(128 + 8 * i, v),
  );
  w.i64(176, p.openedAt);
  return b;
}

/** `LpPosition` bytes at the layout of 09 §9.1 (88 bytes), for the real decoder. */
export function lpBytes(l: Omit<LpPosition, "bump">): Uint8Array {
  const b = new Uint8Array(88);
  const dv = new DataView(b.buffer);
  b[0] = DISCRIMINATOR.LpPosition;
  b[1] = 1;
  b[2] = 255;
  b.set(addrBytes(l.market), 3);
  b.set(addrBytes(l.owner), 35);
  dv.setBigUint64(72, l.shares, true);
  dv.setBigInt64(80, l.lockUntil, true);
  return b;
}

/** A `Config` account, 176 bytes (09 §9.1), with `flags` (bit 0 opens paused, bit 1 deposits). */
export function configBytes(flags = 0): Uint8Array {
  const b = new Uint8Array(176);
  b[0] = DISCRIMINATOR.Config;
  b[1] = 1;
  b[2] = 255;
  b[3] = flags;
  return b;
}
