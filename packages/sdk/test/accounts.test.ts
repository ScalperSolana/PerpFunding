// Account decoders against bytes written at the offsets of the program's layout tests
// (programs/funding/src/state/*.rs, spec 0.4.0), not through the decoder's own reading order.
// The golden vectors of client.json (plan/P5.md task 3) pin the same bytes once they exist.

import { describe, expect, it } from "vitest";

import {
  AccountDecodeError,
  DISCRIMINATOR,
  MARKET_LEN,
  POSITION_LEN,
  bytesAddress,
  decodeMarket,
  decodePosition,
  type MarketParams,
} from "../src/index.ts";

const key = (b: number) => bytesAddress(new Uint8Array(32).fill(b));

class W {
  readonly b: Uint8Array;
  readonly dv: DataView;
  constructor(n: number) {
    this.b = new Uint8Array(n);
    this.dv = new DataView(this.b.buffer);
  }
  u8(at: number, v: number) {
    this.dv.setUint8(at, v);
  }
  i8(at: number, v: number) {
    this.dv.setInt8(at, v);
  }
  u16(at: number, v: number) {
    this.dv.setUint16(at, v, true);
  }
  u32(at: number, v: number) {
    this.dv.setUint32(at, v, true);
  }
  u64(at: number, v: bigint) {
    this.dv.setBigUint64(at, v, true);
  }
  i64(at: number, v: bigint) {
    this.dv.setBigInt64(at, v, true);
  }
  i128(at: number, v: bigint) {
    const m = (1n << 128n) - 1n;
    const u = v & m;
    this.dv.setBigUint64(at, u & ((1n << 64n) - 1n), true);
    this.dv.setBigUint64(at + 8, u >> 64n, true);
  }
  fill(at: number, n: number, v: number) {
    this.b.fill(v, at, at + n);
  }
}

const P: MarketParams = {
  cap: -1n,
  warmupPrints: 2,
  anchorStep: 3n,
  halfSpread: 4n,
  slope: -5n,
  refNotional: 6n,
  refPrints: 7,
  openFeeBps: 8,
  closeFeeBps: 9,
  imBps: 10,
  mmBps: 11,
  minNotional: 12n,
  maxNotional: 13n,
  maxOi: 14n,
  bufferFloor: 15n,
  bufferBps: 16,
  minNavToOpen: 17n,
  minDeposit: 18n,
  maxMarkAgeSlots: 19,
  permissioned: 1,
};

/** MarketParamsData at `o` (layout_params: 0, 16, 24, 40, 56, 72, 80, 84, …, 152, 156). */
function params(w: W, o: number, p: MarketParams) {
  w.i128(o + 0, p.cap);
  w.u32(o + 16, p.warmupPrints);
  w.i128(o + 24, p.anchorStep);
  w.i128(o + 40, p.halfSpread);
  w.i128(o + 56, p.slope);
  w.u64(o + 72, p.refNotional);
  w.u32(o + 80, p.refPrints);
  w.u16(o + 84, p.openFeeBps);
  w.u16(o + 86, p.closeFeeBps);
  w.u16(o + 88, p.imBps);
  w.u16(o + 90, p.mmBps);
  w.u64(o + 96, p.minNotional);
  w.u64(o + 104, p.maxNotional);
  w.u64(o + 112, p.maxOi);
  w.u64(o + 120, p.bufferFloor);
  w.u16(o + 128, p.bufferBps);
  w.u64(o + 136, p.minNavToOpen);
  w.u64(o + 144, p.minDeposit);
  w.u32(o + 152, p.maxMarkAgeSlots);
  w.u8(o + 156, p.permissioned);
}

function market(): W {
  const w = new W(MARKET_LEN);
  w.fill(0, MARKET_LEN, 0xaa); // padding must not matter
  w.u8(0, DISCRIMINATOR.Market);
  w.u8(1, 1);
  w.u8(2, 254);
  w.u8(3, 1); // Live
  w.u8(4, 0b1001);
  [5, 6, 7, 8].forEach((o, i) => w.u8(o, 250 + i));
  w.i8(9, -2);
  w.u16(10, 3);
  w.u32(12, 77);
  w.fill(16, 16, 0);
  w.b.set(new TextEncoder().encode("SOL"), 16);
  w.fill(32, 32, 9);
  w.u64(64, 1000n);
  params(w, 72, P);
  params(w, 232, { ...P, cap: 99n });
  w.i64(392, 123n);
  w.i64(400, 1_800_000_000n);
  w.u32(408, 41);
  w.i64(416, -7n);
  w.i128(424, -(10n ** 20n));
  w.i128(440, 5n * 10n ** 12n);
  for (let i = 0; i < 24; i++) w.i128(456 + 16 * i, BigInt(i) - 12n);
  w.i128(840, -12n);
  w.u8(856, 17);
  w.i128(864, 21n);
  w.u64(880, 22n);
  w.u64(888, 23n);
  w.i64(896, 24n);
  w.i64(904, 0n);
  w.u8(912, 1);
  [920, 928, 936].forEach((o, i) => w.u64(o, BigInt(100 + i)));
  w.u32(944, 4);
  [952, 960, 968, 976, 984, 992].forEach((o, i) => w.u64(o, BigInt(200 + i)));
  for (let i = 0; i < 25; i++) {
    w.i64(1000 + 24 * i, BigInt(i));
    w.u64(1008 + 24 * i, BigInt(10 * i));
    w.u64(1016 + 24 * i, BigInt(i));
  }
  for (let i = 0; i < 32; i++) {
    const o = 1600 + 128 * i;
    w.u8(o, i === 0 ? 1 : i === 1 ? 2 : 0);
    w.u32(o + 4, 30 + i);
    w.u32(o + 8, i);
    w.u64(o + 16, BigInt(1000 * i));
    w.i128(o + 24, BigInt(-i));
    w.i128(o + 40, BigInt(2 * i));
    w.i128(o + 56, BigInt(-3 * i));
    w.i128(o + 72, BigInt(4 * i));
    w.u64(o + 88, BigInt(600 * i));
    w.i128(o + 96, BigInt(-5 * i));
    w.i128(o + 112, BigInt(6 * i));
  }
  return w;
}

describe("decodeMarket (5,696 bytes, spec 0.4.0)", () => {
  it("reads every field at the program's offsets", () => {
    const m = decodeMarket(market().b);
    expect(m).toMatchObject({
      bump: 254,
      status: "Live",
      flags: 9,
      vaultBumps: [250, 251, 252, 253],
      baseLotDecimals: -2,
      sourceSlot: 3,
      assetId: 77,
      symbol: "SOL",
      phoenixMarket: key(9),
      tickSize: 1000n,
      params: P,
      paramsEta: 123n,
      genesisBoundary: 1_800_000_000n,
      lastK: 41,
      srcCum: -7n,
      index: -(10n ** 20n),
      anchor: 5n * 10n ** 12n,
      ringSum: -12n,
      ringPos: 17,
      warmupSum: 21n,
      lastMark: 22n,
      lastSyncSlot: 23n,
      lastSyncTs: 24n,
      frozenAt: 0n,
      pauseSeen: 1,
      lpCash: 100n,
      totalShares: 101n,
      grossOi: 102n,
      openPositions: 4,
      marginTotal: 200n,
      claimableTotal: 201n,
      protocolFees: 202n,
      unvestedFees: 203n,
      badDebt: 204n,
      unfundedTotal: 205n,
    });
    expect(m.pendingParams).toEqual({ ...P, cap: 99n });
    expect(m.ring).toHaveLength(24);
    expect(m.ring[0]).toBe(-12n);
    expect(m.ring[23]).toBe(11n);
    expect(m.feeBuckets).toHaveLength(25);
    expect(m.feeBuckets[24]).toEqual({ start: 24n, total: 240n, vested: 24n });
    expect(m.series).toHaveLength(32);
    expect(m.series[0]!.state).toBe("Live");
    expect(m.series[1]!.state).toBe("Sealed");
    expect(m.series[31]).toEqual({
      state: "Empty",
      expiryK: 61,
      count: 31,
      g: 31_000n,
      a: -31n,
      b: 62n,
      c: -93n,
      expiryIndex: 124n,
      gLong: 18_600n,
      bLong: -155n,
      cLong: 186n,
    });
  });

  it("refuses a wrong length, discriminator, version or status", () => {
    const w = market();
    expect(() => decodeMarket(w.b.subarray(0, 4416))).toThrow(AccountDecodeError);
    const bad = (at: number, v: number) => {
      const c = market();
      c.u8(at, v);
      return () => decodeMarket(c.b);
    };
    expect(bad(0, DISCRIMINATOR.Position)).toThrow(/discriminator/);
    expect(bad(1, 2)).toThrow(/version/);
    expect(bad(3, 3)).toThrow(/status/);
    expect(bad(1600, 3)).toThrow(/SeriesSlot.state/);
  });
});

function position(): W {
  const w = new W(POSITION_LEN);
  w.u8(0, DISCRIMINATOR.Position);
  w.u8(1, 1);
  w.u8(2, 253);
  w.u8(3, 4); // Unfunded
  w.i8(4, -1);
  w.u16(6, 5);
  w.fill(8, 32, 1);
  w.fill(40, 32, 2);
  w.u64(72, 7n);
  w.u64(80, 10n ** 9n);
  w.i128(88, -(3n * 10n ** 12n));
  w.u32(104, 5);
  w.u32(108, 29);
  w.i128(112, -(10n ** 13n));
  w.u64(128, 1n);
  w.u64(136, 2n);
  w.u64(144, 3n);
  w.u64(152, 4n);
  w.u64(160, 5n);
  w.u64(168, 6n);
  w.i64(176, 1_800_000_107n);
  return w;
}

describe("decodePosition (184 bytes)", () => {
  it("reads every field at the program's offsets", () => {
    expect(decodePosition(position().b)).toEqual({
      bump: 253,
      status: "Unfunded",
      side: -1,
      closeFeeBps: 5,
      market: key(1),
      owner: key(2),
      nonce: 7n,
      notional: 10n ** 9n,
      fixedRate: -(3n * 10n ** 12n),
      kOpen: 5,
      expiryK: 29,
      indexOpen: -(10n ** 13n),
      margin: 1n,
      im: 2n,
      mm: 3n,
      openFee: 4n,
      claimable: 5n,
      unfunded: 6n,
      openedAt: 1_800_000_107n,
    });
  });

  it("refuses a status of 0, a side of 0 and a wrong length", () => {
    const a = position();
    a.u8(3, 0);
    expect(() => decodePosition(a.b)).toThrow(/status/);
    const b = position();
    b.i8(4, 0);
    expect(() => decodePosition(b.b)).toThrow(/side/);
    expect(() => decodePosition(new Uint8Array(183))).toThrow(AccountDecodeError);
  });
});
