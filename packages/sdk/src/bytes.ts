/**
 * Little-endian readers and writers over byte arrays, and address <-> bytes.
 *
 * Ported from Opstra packages/sdk/src/bytes.ts at commit d6f02434e2d95b72ca5a013d55aed0829682cfac
 * (ADR-0002, engineering-rules §9).
 */

import { getAddressDecoder, getAddressEncoder, type Address } from "@solana/kit";

const addrEnc = getAddressEncoder();
const addrDec = getAddressDecoder();

/** The 32 bytes of an address. */
export function addressBytes(a: Address): Uint8Array {
  return new Uint8Array(addrEnc.encode(a));
}

/** The address of 32 bytes. */
export function bytesAddress(b: Uint8Array): Address {
  if (b.length !== 32) throw new RangeError(`an address is 32 bytes, got ${b.length}`);
  return addrDec.decode(b);
}

/** Unsigned little-endian integer of `n` bytes. */
export function readU(b: Uint8Array, at: number, n: number): bigint {
  if (at < 0 || at + n > b.length) throw new RangeError(`read past end (${at}+${n} > ${b.length})`);
  let x = 0n;
  for (let i = n - 1; i >= 0; i--) x = (x << 8n) | BigInt(b[at + i] ?? 0);
  return x;
}

/** Signed (two's complement) little-endian integer of `n` bytes. */
export function readI(b: Uint8Array, at: number, n: number): bigint {
  const u = readU(b, at, n);
  const bits = BigInt(8 * n);
  return u >= 1n << (bits - 1n) ? u - (1n << bits) : u;
}

/** `v` as `n` little-endian bytes, unsigned or two's complement. Throws when it does not fit. */
export function writeLE(v: bigint, n: number, signed: boolean): Uint8Array {
  const bits = BigInt(8 * n);
  const lo = signed ? -(1n << (bits - 1n)) : 0n;
  const hi = signed ? (1n << (bits - 1n)) - 1n : (1n << bits) - 1n;
  if (v < lo || v > hi) throw new RangeError(`${v} does not fit ${signed ? "i" : "u"}${8 * n}`);
  let x = v < 0n ? v + (1n << bits) : v;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return out;
}

/** Concatenates byte arrays. */
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A sequential little-endian reader that fails on a read past the end. */
export class Reader {
  at = 0;
  readonly b: Uint8Array;
  constructor(b: Uint8Array, at = 0) {
    this.b = b;
    this.at = at;
  }
  #take(n: number): number {
    const at = this.at;
    if (at + n > this.b.length)
      throw new RangeError(`read past end (${at}+${n} > ${this.b.length})`);
    this.at += n;
    return at;
  }
  u8(): number {
    return this.b[this.#take(1)]!;
  }
  i8(): number {
    const v = this.u8();
    return v >= 128 ? v - 256 : v;
  }
  u16(): number {
    return Number(readU(this.b, this.#take(2), 2));
  }
  u32(): number {
    return Number(readU(this.b, this.#take(4), 4));
  }
  u64(): bigint {
    return readU(this.b, this.#take(8), 8);
  }
  i64(): bigint {
    return readI(this.b, this.#take(8), 8);
  }
  i128(): bigint {
    return readI(this.b, this.#take(16), 16);
  }
  bytes(n: number): Uint8Array {
    const at = this.#take(n);
    return this.b.slice(at, at + n);
  }
  address(): Address {
    return bytesAddress(this.bytes(32));
  }
  skip(n: number): void {
    this.#take(n);
  }
  get remaining(): number {
    return this.b.length - this.at;
  }
}

/** Base64 to bytes, or null when the text is not base64. */
export function fromBase64(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4 !== 0) return null;
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Bytes to base64. */
export function toBase64(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}
