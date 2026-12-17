// Events (09 §9.4): lengths pinned against programs/funding/src/event.rs `len::*`, a synthetic
// body per tag round-tripped, and the log walk of parseLogs. The golden vectors of
// crates/funding-client (task 3) add real program runs once they exist (vectors.test.ts).

import { readFileSync } from "node:fs";

import { address, type Address } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { bytesAddress, toBase64 } from "../src/bytes.ts";
import {
  EVENT_SPEC,
  EventDecodeError,
  decodeEvent,
  encodeEvent,
  eventLength,
  parseLogs,
  symbolBytes,
  symbolText,
  type EventTag,
  type FundingEvent,
} from "../src/events.ts";
import { PARAMS_FIELDS } from "../src/params.ts";

const P = 143; // PACKED_PARAMS_LEN
/** The expressions of event.rs `len::*`, copied as written there. */
const RUST_LEN: Record<number, number> = {
  1: 1 + 32 + 4 + 16 + 8 + P,
  2: 1 + 32 + 4 + 16,
  3: 1 + 32 + 1 + 32,
  4: 1 + 32 + P + 8,
  5: 1 + 32 + P + 8,
  6: 1 + 32 + P + 8,
  7: 1 + 32 + 4 + 4 + 8 + 16 + 8 + 16 + 16 + 16,
  8: 1 + 32 + 4 + 16,
  9: 1 + 32 + 4 + 16 + 8,
  10: 1 + 32 + 32 + 8 + 8 + 16 + 8,
  11: 1 + 32 + 32 + 8 + 8 + 16 + 16 + 8,
  12: 1 + 32 + 8 + 8,
  13: 1 + 32 + 32 + 32 + 1 + 8 + 16 + 4 + 16 + 4 + 8 + 8 + 8,
  14: 1 + 32 + 32 + 8 + 8,
  15: 1 + 32 + 32 + 32 + 6 * 16 + 8 + 8 + 8,
  16: 1 + 32 + 3 * 32 + 16 + 16 + 4 * 8,
  17: 1 + 32 + 32 + 32 + 4 + 16 + 16 + 8 + 8,
  18: 1 + 32 + 32 + 32 + 8,
  19: 1 + 32 + 32 + 8 + 8 + 8,
  20: 1 + 32 + 8,
  21: 1 + 32 + 1 + 32,
  22: 1 + 32 + 4 + 1 + 1,
  23: 1 + 32 + 4 * 32,
  24: 1 + 32 + 1 + 32,
  25: 1 + 32 + 32 + 32 + 1,
  26: 1 + 32 + 1 + 32 + 8,
  27: 1 + 32 + 1,
  // UnfundedPaid, spec 0.4.0 09 §9.4 (not yet in event.rs): market, position, owner, 3 × u64.
  28: 1 + 32 * 3 + 8 * 3,
};

const TAGS = Object.keys(EVENT_SPEC).map(Number) as EventTag[];
/** An address whose 32 bytes are all `b`. */
const key = (b: number): Address => bytesAddress(new Uint8Array(32).fill(b));
const PROGRAM = key(200);
const OTHER = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

/**
 * Field `i` of tag `t` filled from `(t, i)`: every offset gets a distinct value, and signed
 * fields alternate sign so every sign extension is exercised (the synthetic vectors of task 3).
 */
function synthetic(tag: EventTag): FundingEvent {
  const fields: Record<string, unknown> = {};
  (EVENT_SPEC[tag].fields as readonly (readonly [string, string])[]).forEach(([k, t], i) => {
    const seed = BigInt(tag * 100 + i + 1);
    const neg = i % 2 === 1;
    switch (t) {
      case "u8":
        fields[k] = Number(seed % 256n);
        break;
      case "i8":
        fields[k] = neg ? -1 : 1;
        break;
      case "u16":
        fields[k] = Number(seed);
        break;
      case "u32":
        fields[k] = Number(seed * 1_000_003n);
        break;
      case "u64":
        fields[k] = 2n ** 63n + seed;
        break;
      case "i64":
        fields[k] = neg ? -(2n ** 62n) - seed : 2n ** 62n + seed;
        break;
      case "i128":
        fields[k] = neg ? -(2n ** 126n) - seed : 2n ** 126n + seed;
        break;
      case "key":
        fields[k] = key((tag + i) % 256);
        break;
      case "symbol":
        fields[k] = symbolBytes(`S${tag}`);
        break;
      case "params":
        fields[k] = Object.fromEntries(
          PARAMS_FIELDS.map(([pk, pt], j) => {
            const v = BigInt(tag * 1000 + j + 1);
            return [
              pk,
              pt === "u64" || pt === "i128" ? (pt === "i128" ? -v : v) : Number(v % 200n),
            ];
          }),
        );
        break;
    }
  });
  return { tag, name: EVENT_SPEC[tag].name, fields } as FundingEvent;
}

const data = (b: Uint8Array) => `Program data: ${toBase64(b)}`;

describe("event layouts", () => {
  it("every tag of 09 §9.4 has a decoder, with event.rs's length", () => {
    expect(TAGS).toEqual(Array.from({ length: 28 }, (_, i) => i + 1)); // 28: spec 0.4.0
    for (const t of TAGS) expect(eventLength(t), EVENT_SPEC[t].name).toBe(RUST_LEN[t]);
  });

  it("a synthetic body per tag round-trips and keeps every field", () => {
    for (const t of TAGS) {
      const e = synthetic(t);
      const bytes = encodeEvent(e);
      expect(bytes.length).toBe(RUST_LEN[t]);
      expect(bytes[0]).toBe(t);
      const d = decodeEvent(bytes);
      expect(d).toEqual(e);
      expect(encodeEvent(d)).toEqual(bytes);
    }
  });

  it("reads PrintsApplied at the offsets of event.rs", () => {
    const b = new Uint8Array(121);
    b[0] = 7;
    b.set(new Uint8Array(32).fill(9), 1); // market
    b[33] = 5; // first_k = 5
    b[37] = 2; // n = 2
    b[41] = 0x10; // last_boundary = 16
    b.fill(0xff, 49, 65); // delta_cum = -1
    b[65] = 3; // price = 3
    b[73] = 4; // raw_total = 4
    b[89] = 6; // index = 6
    b.fill(0xff, 105, 121); // anchor = -1
    const e = decodeEvent(b);
    expect(e.name).toBe("PrintsApplied");
    if (e.name !== "PrintsApplied") return;
    expect(e.fields).toEqual({
      market: key(9),
      firstK: 5,
      n: 2,
      lastBoundary: 16n,
      deltaCum: -1n,
      price: 3n,
      rawTotal: 4n,
      index: 6n,
      anchor: -1n,
    });
  });

  it("an unknown tag or a wrong length is a decode error", () => {
    expect(() => decodeEvent(Uint8Array.of(0))).toThrow(EventDecodeError);
    expect(() => decodeEvent(Uint8Array.of(28))).toThrow(EventDecodeError);
    expect(() => decodeEvent(new Uint8Array(0))).toThrow(EventDecodeError);
    const ok = encodeEvent(synthetic(2));
    expect(() => decodeEvent(ok.slice(0, -1))).toThrow(EventDecodeError);
    expect(() => decodeEvent(Uint8Array.of(...ok, 0))).toThrow(EventDecodeError);
  });
});

describe("parseLogs", () => {
  const a = encodeEvent(synthetic(7));
  const b = encodeEvent(synthetic(13));

  it("keeps only this program's lines, inside its own invocation", () => {
    const logs = [
      `Program ${OTHER} invoke [1]`,
      data(a), // another program's event
      `Program ${OTHER} success`,
      `Program ${PROGRAM} invoke [1]`,
      "Program log: hello",
      data(a),
      `Program ${OTHER} invoke [2]`,
      data(b), // a CPI target's line
      `Program ${OTHER} consumed 100 of 200 compute units`,
      `Program ${OTHER} success`,
      data(b),
      `Program ${PROGRAM} consumed 9000 of 200000 compute units`,
      `Program return: ${PROGRAM} AQ==`,
      `Program ${PROGRAM} success`,
      data(a), // outside any invocation
    ];
    const p = parseLogs(PROGRAM, logs);
    expect(p.events.map((e) => e.tag)).toEqual([7, 13]);
    expect(p.undecoded).toEqual([]);
    expect(p.truncated).toBe(false);
    expect(p.items.map((x) => x.event?.tag)).toEqual([7, 13]);
  });

  it("keeps an unknown tag or a bad body in undecoded, in order", () => {
    const unknown = Uint8Array.of(99, 1, 2, 3);
    const logs = [
      `Program ${PROGRAM} invoke [1]`,
      data(a),
      data(unknown),
      "Program data: !!notbase64!!",
      data(b),
      `Program ${PROGRAM} failed: custom program error: 0x1a`,
    ];
    const p = parseLogs(PROGRAM, logs);
    expect(p.events.map((e) => e.tag)).toEqual([7, 13]);
    expect(p.undecoded).toHaveLength(2);
    expect(p.undecoded[0]).toEqual(unknown);
    expect(p.items.map((x) => (x.event ? x.event.tag : null))).toEqual([7, null, null, 13]);
  });

  it("a line of several chunks is one undecoded body of the decoded chunks, as in Rust (R7-38)", () => {
    const [h, t] = [a.subarray(0, 10), a.subarray(10)];
    const logs = [
      `Program ${PROGRAM} invoke [1]`,
      `Program data: ${toBase64(h)} ${toBase64(t)}`,
      `Program data: ${toBase64(b)}  `,
      `Program data: ${toBase64(h)} !!`,
      `Program ${PROGRAM} success`,
    ];
    const p = parseLogs(PROGRAM, logs);
    // A single chunk with trailing spaces still decodes.
    expect(p.events.map((e) => e.tag)).toEqual([13]);
    expect(p.undecoded).toEqual([a, new TextEncoder().encode(`${toBase64(h)} !!`)]);
    expect(p.items.map((x) => (x.event ? x.event.tag : null))).toEqual([null, 13, null]);
  });

  it("agrees with funding_client::events::parse_logs on the shared cases (R7-38)", () => {
    // test/log-cases.json is also run through the Rust parser by
    // crates/funding-math-wasm/tests/log_cases.rs, with the same expectations.
    const file = JSON.parse(readFileSync(new URL("./log-cases.json", import.meta.url), "utf8")) as {
      program: string;
      cases: {
        name: string;
        logs: string[];
        tags: number[];
        undecoded: string[];
        truncated: boolean;
      }[];
    };
    expect(file.cases.length).toBeGreaterThanOrEqual(10);
    for (const c of file.cases) {
      const p = parseLogs(file.program, c.logs);
      expect([
        c.name,
        p.events.map((e) => e.tag),
        p.undecoded.map((u) => Buffer.from(u).toString("hex")),
        p.truncated,
      ]).toEqual([c.name, c.tags, c.undecoded, c.truncated]);
    }
  });

  it("sets truncated on a Log truncated line", () => {
    const p = parseLogs(PROGRAM, [`Program ${PROGRAM} invoke [1]`, data(a), "Log truncated"]);
    expect(p.truncated).toBe(true);
    expect(p.events).toHaveLength(1);
  });
});

describe("symbol fields", () => {
  it("keep the raw 16 bytes; symbolText trims the trailing zeros", () => {
    const b = symbolBytes("SOL");
    expect(b.length).toBe(16);
    expect(symbolText(b)).toBe("SOL");
    expect(() => symbolBytes("X".repeat(17))).toThrow(RangeError);
    // Bytes that are not text still round-trip exactly (funding_client keeps them raw too).
    const raw = Uint8Array.from({ length: 16 }, (_, i) => 0x80 + i);
    const created = synthetic(1);
    if (created.name !== "MarketCreated") throw new Error("tag 1");
    const e = decodeEvent(
      encodeEvent({
        tag: 1,
        name: "MarketCreated",
        fields: {
          market: key(1),
          assetId: 7,
          symbol: raw,
          genesisBoundary: 0n,
          params: created.fields.params,
        },
      } as FundingEvent),
    );
    expect(e.name === "MarketCreated" && [...e.fields.symbol]).toEqual([...raw]);
  });
});
