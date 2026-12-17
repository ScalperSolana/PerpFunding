/**
 * The program's events (09 §9.4): one tag byte, then fixed-width little-endian fields, emitted
 * with `sol_log_data` and logged as `Program data: <base64>`. Field names are camelCase forms
 * of 09 §9.4's names; widths are those of `programs/funding/src/event.rs`. Same rules as the
 * Rust `funding_client::events` module (plan/P5.md task 1): only lines inside this program's
 * own invocation count, and a tag or length this SDK does not know is kept in `undecoded`,
 * never dropped (06 §6.4).
 *
 * The log-stack walk follows Opstra packages/sdk/src/events.ts at commit
 * d6f02434e2d95b72ca5a013d55aed0829682cfac (ADR-0002, engineering-rules §9).
 */

import type { Address } from "@solana/kit";

import { Reader, addressBytes, concat, fromBase64, toBase64, writeLE } from "./bytes.ts";
import { PACKED_PARAMS_LEN, packParams, readPackedParams, type MarketParams } from "./params.ts";

type FieldType = "u8" | "i8" | "u16" | "u32" | "u64" | "i64" | "i128" | "key" | "symbol" | "params";

const WIDTH: Record<FieldType, number> = {
  u8: 1,
  i8: 1,
  u16: 2,
  u32: 4,
  u64: 8,
  i64: 8,
  i128: 16,
  key: 32,
  symbol: 16,
  params: PACKED_PARAMS_LEN,
};

const PARAMS_EVENT = [
  ["market", "key"],
  ["params", "params"],
  ["eta", "i64"],
] as const;

/** Every event: name and fields in wire order (09 §9.4, `event.rs`). */
export const EVENT_SPEC = {
  1: {
    name: "MarketCreated",
    fields: [
      ["market", "key"],
      ["assetId", "u32"],
      ["symbol", "symbol"],
      ["genesisBoundary", "i64"],
      ["params", "params"],
    ],
  },
  2: {
    name: "MarketLive",
    fields: [
      ["market", "key"],
      ["lastK", "u32"],
      ["anchor", "i128"],
    ],
  },
  3: {
    name: "MarketFlagsSet",
    fields: [
      ["market", "key"],
      ["flags", "u8"],
      ["by", "key"],
    ],
  },
  4: { name: "ParamsQueued", fields: PARAMS_EVENT },
  5: { name: "ParamsExecuted", fields: PARAMS_EVENT },
  6: { name: "ParamsCancelled", fields: PARAMS_EVENT },
  7: {
    name: "PrintsApplied",
    fields: [
      ["market", "key"],
      ["firstK", "u32"],
      ["n", "u32"],
      ["lastBoundary", "i64"],
      ["deltaCum", "i128"],
      ["price", "u64"],
      ["rawTotal", "i128"],
      ["index", "i128"],
      ["anchor", "i128"],
    ],
  },
  8: {
    name: "SeriesSealed",
    fields: [
      ["market", "key"],
      ["expiryK", "u32"],
      ["expiryIndex", "i128"],
    ],
  },
  9: {
    name: "MarketFrozen",
    fields: [
      ["market", "key"],
      ["lastK", "u32"],
      ["index", "i128"],
      ["frozenAt", "i64"],
    ],
  },
  10: {
    name: "LiquidityDeposited",
    fields: [
      ["market", "key"],
      ["owner", "key"],
      ["amount", "u64"],
      ["shares", "u64"],
      ["navBefore", "i128"],
      ["totalSharesAfter", "u64"],
    ],
  },
  11: {
    name: "LiquidityWithdrawn",
    fields: [
      ["market", "key"],
      ["owner", "key"],
      ["shares", "u64"],
      ["amount", "u64"],
      ["navExit", "i128"],
      ["haircut", "i128"],
      ["totalSharesAfter", "u64"],
    ],
  },
  12: {
    name: "FeesVested",
    fields: [
      ["market", "key"],
      ["amount", "u64"],
      ["lpCashAfter", "u64"],
    ],
  },
  13: {
    name: "PositionOpened",
    fields: [
      ["market", "key"],
      ["position", "key"],
      ["owner", "key"],
      ["side", "i8"],
      ["notional", "u64"],
      ["fixedRate", "i128"],
      ["kOpen", "u32"],
      ["indexOpen", "i128"],
      ["expiryK", "u32"],
      ["margin", "u64"],
      ["fee", "u64"],
      ["lpFee", "u64"],
    ],
  },
  14: {
    name: "MarginChanged",
    fields: [
      ["market", "key"],
      ["position", "key"],
      ["delta", "i64"],
      ["marginAfter", "u64"],
    ],
  },
  15: {
    name: "PositionClosed",
    fields: [
      ["market", "key"],
      ["position", "key"],
      ["owner", "key"],
      ["pnlFinal", "i128"],
      ["pnlPending", "i128"],
      ["pnlMtm", "i128"],
      ["m", "i128"],
      ["h", "i128"],
      ["fUnwind", "i128"],
      ["fee", "u64"],
      ["payout", "u64"],
      ["badDebt", "u64"],
    ],
  },
  16: {
    name: "PositionLiquidated",
    fields: [
      ["market", "key"],
      ["position", "key"],
      ["owner", "key"],
      ["liquidator", "key"],
      ["pnlFinal", "i128"],
      ["equity", "i128"],
      ["reward", "u64"],
      ["poolCut", "u64"],
      ["claimable", "u64"],
      ["badDebt", "u64"],
    ],
  },
  17: {
    name: "PositionSettled",
    fields: [
      ["market", "key"],
      ["position", "key"],
      ["owner", "key"],
      ["kEval", "u32"],
      ["indexEval", "i128"],
      ["pnlFinal", "i128"],
      ["claimable", "u64"],
      ["badDebt", "u64"],
    ],
  },
  18: {
    name: "PositionClaimed",
    fields: [
      ["market", "key"],
      ["position", "key"],
      ["owner", "key"],
      ["amount", "u64"],
    ],
  },
  19: {
    name: "PoolShortfall",
    fields: [
      ["market", "key"],
      ["position", "key"],
      ["owed", "u64"],
      ["paid", "u64"],
      ["unfunded", "u64"],
    ],
  },
  20: {
    name: "ProtocolFeesSwept",
    fields: [
      ["market", "key"],
      ["amount", "u64"],
    ],
  },
  21: {
    name: "ConfigChanged",
    fields: [
      ["config", "key"],
      ["kind", "u8"],
      ["key", "key"],
    ],
  },
  22: {
    name: "PhoenixPauseSeen",
    fields: [
      ["market", "key"],
      ["lastK", "u32"],
      ["fundingPaused", "u8"],
      ["phoenixStatus", "u8"],
    ],
  },
  23: {
    name: "ConfigInitialized",
    fields: [
      ["config", "key"],
      ["admin", "key"],
      ["guardian", "key"],
      ["treasury", "key"],
      ["usdcMint", "key"],
    ],
  },
  24: {
    name: "GlobalFlagsSet",
    fields: [
      ["config", "key"],
      ["flags", "u8"],
      ["by", "key"],
    ],
  },
  25: {
    name: "PermitSet",
    fields: [
      ["config", "key"],
      ["market", "key"],
      ["wallet", "key"],
      ["bits", "u8"],
    ],
  },
  26: {
    name: "ConfigChangeQueued",
    fields: [
      ["config", "key"],
      ["kind", "u8"],
      ["key", "key"],
      ["eta", "i64"],
    ],
  },
  27: {
    name: "ConfigChangeCancelled",
    fields: [
      ["config", "key"],
      ["kind", "u8"],
    ],
  },
  /** Spec 0.4.0 (R4-01): a claim's pay-down of `unfunded` from the LP vault, after `PositionClaimed`. */
  28: {
    name: "UnfundedPaid",
    fields: [
      ["market", "key"],
      ["position", "key"],
      ["owner", "key"],
      ["amount", "u64"],
      ["unfunded", "u64"],
      ["unfundedTotal", "u64"],
    ],
  },
} as const satisfies Record<
  number,
  { name: string; fields: readonly (readonly [string, FieldType])[] }
>;

type Spec = typeof EVENT_SPEC;
export type EventTag = keyof Spec;

type TsOf<T extends FieldType> = T extends "u64" | "i64" | "i128"
  ? bigint
  : T extends "key"
    ? Address
    : T extends "symbol"
      ? Uint8Array
      : T extends "params"
        ? MarketParams
        : number;

type FieldsOf<F extends readonly (readonly [string, FieldType])[]> = {
  [E in F[number] as E[0]]: TsOf<E[1]>;
};

type EventOf<K extends EventTag> = {
  tag: K;
  name: Spec[K]["name"];
  fields: FieldsOf<Spec[K]["fields"]>;
};

/** A decoded event: `name` is the discriminant. */
export type FundingEvent = { [K in EventTag]: EventOf<K> }[EventTag];
export type EventName = FundingEvent["name"];
/** The event named `N`. */
export type EventNamed<N extends EventName> = Extract<FundingEvent, { name: N }>;

/** The encoded length of each tag's event, tag byte included. */
export function eventLength(tag: EventTag): number {
  return 1 + EVENT_SPEC[tag].fields.reduce((s, [, t]) => s + WIDTH[t as FieldType], 0);
}

/** An event body this SDK cannot read: an unknown tag or a length that does not match. */
export class EventDecodeError extends Error {
  override name = "EventDecodeError";
}

const isTag = (t: number): t is EventTag => Object.hasOwn(EVENT_SPEC, t);

const symbolDecoder = new TextDecoder("utf-8", { fatal: false });

/**
 * A `symbol` field's text: its 16 bytes up to the trailing zeros, as UTF-8. The event keeps the
 * raw bytes, as `funding_client::events` does, so any body decodes and encodes back exactly.
 */
export function symbolText(b: Uint8Array): string {
  let end = b.length;
  while (end > 0 && b[end - 1] === 0) end--;
  return symbolDecoder.decode(b.subarray(0, end));
}

/** A symbol's 16 bytes: `s` as UTF-8, zero-padded. Throws past 16 bytes. */
export function symbolBytes(s: string): Uint8Array {
  const t = new TextEncoder().encode(s);
  if (t.length > 16) throw new RangeError("symbol over 16 bytes");
  const b = new Uint8Array(16);
  b.set(t);
  return b;
}

/** Decodes one event body (tag byte first). Throws [`EventDecodeError`]. */
export function decodeEvent(bytes: Uint8Array): FundingEvent {
  const tag = bytes[0];
  if (tag === undefined || !isTag(tag)) throw new EventDecodeError(`unknown event tag ${tag}`);
  const spec = EVENT_SPEC[tag];
  if (bytes.length !== eventLength(tag)) {
    throw new EventDecodeError(`${spec.name}: ${bytes.length} bytes, expected ${eventLength(tag)}`);
  }
  const r = new Reader(bytes, 1);
  const fields: Record<string, unknown> = {};
  for (const [k, t] of spec.fields as readonly (readonly [string, FieldType])[]) {
    switch (t) {
      case "u8":
        fields[k] = r.u8();
        break;
      case "i8":
        fields[k] = r.i8();
        break;
      case "u16":
        fields[k] = r.u16();
        break;
      case "u32":
        fields[k] = r.u32();
        break;
      case "u64":
        fields[k] = r.u64();
        break;
      case "i64":
        fields[k] = r.i64();
        break;
      case "i128":
        fields[k] = r.i128();
        break;
      case "key":
        fields[k] = r.address();
        break;
      case "symbol":
        fields[k] = r.bytes(16).slice();
        break;
      case "params":
        fields[k] = readPackedParams(r);
        break;
    }
  }
  return { tag, name: spec.name, fields } as FundingEvent;
}

/** Encodes an event (the inverse of [`decodeEvent`]); used by tests and fixtures. */
export function encodeEvent(e: FundingEvent): Uint8Array {
  const spec = EVENT_SPEC[e.tag];
  const f = e.fields as Record<string, unknown>;
  const parts: Uint8Array[] = [Uint8Array.of(e.tag)];
  for (const [k, t] of spec.fields as readonly (readonly [string, FieldType])[]) {
    const v = f[k];
    switch (t) {
      case "u8":
      case "u16":
      case "u32":
      case "u64":
        parts.push(writeLE(BigInt(v as number | bigint), WIDTH[t], false));
        break;
      case "i8":
      case "i64":
      case "i128":
        parts.push(writeLE(BigInt(v as number | bigint), WIDTH[t], true));
        break;
      case "key":
        parts.push(addressBytes(v as Address));
        break;
      case "symbol": {
        const b = v as Uint8Array;
        if (b.length !== 16) throw new RangeError("symbol: 16 bytes");
        parts.push(b);
        break;
      }
      case "params":
        parts.push(packParams(v as MarketParams));
        break;
    }
  }
  return concat(...parts);
}

/** The result of [`parseLogs`]. */
export interface ParsedLogs {
  /** Events this SDK decoded, in log order. */
  events: FundingEvent[];
  /** Bodies of this program's `Program data:` lines it could not decode, in log order. */
  undecoded: Uint8Array[];
  /** The runtime truncated the logs: events may be missing. */
  truncated: boolean;
  /** Every data line of this program in log order, decoded or not (for an indexer's `idx`). */
  items: ({ event: FundingEvent; raw: Uint8Array } | { event: null; raw: Uint8Array })[];
}

// As funding_client::events (`invoked`, `returned`): an invoke line names a 32 to 44 character
// base58 id; only "<id> success" and "<id> failed…" end an invocation (R7-38).
const INVOKE = /^Program ([1-9A-HJ-NP-Za-km-z]{32,44}) invoke \[\d+\]$/;

function returned(l: string): boolean {
  if (!l.startsWith("Program ")) return false;
  const rest = l.slice("Program ".length);
  if (rest.startsWith("log:") || rest.startsWith("data:") || rest.startsWith("return:")) {
    return false;
  }
  const i = rest.indexOf(" ");
  if (i < 0) return false;
  const tail = rest.slice(i + 1);
  return tail === "success" || tail.startsWith("failed");
}

/** Base64 as Rust's STANDARD engine reads it: padded, and canonical (no stray trailing bits). */
function strictBase64(s: string): Uint8Array | null {
  const b = fromBase64(s);
  return b !== null && toBase64(b) === s ? b : null;
}
const DATA = "Program data: ";

/**
 * This program's events in a transaction's log messages. Only `Program data:` lines emitted
 * while `programId` is the innermost invoked program count: a CPI target's lines and another
 * program's lines are ignored. A `Log truncated` line sets `truncated`.
 */
export function parseLogs(programId: Address | string, logs: readonly string[]): ParsedLogs {
  const stack: boolean[] = [];
  const out: ParsedLogs = { events: [], undecoded: [], truncated: false, items: [] };
  for (const l of logs) {
    if (l.startsWith("Log truncated")) {
      out.truncated = true;
      continue;
    }
    const inv = INVOKE.exec(l);
    if (inv) {
      stack.push(inv[1] === programId);
      continue;
    }
    if (l.startsWith(DATA)) {
      if (stack[stack.length - 1] !== true) continue;
      const text = l.slice(DATA.length);
      // As funding_client::events::parse_logs: the line's space-separated base64 chunks. One
      // chunk is an event body; several are concatenated into one undecoded body; a chunk that
      // is not base64 leaves the line's text undecoded (R7-38).
      const chunks = text
        .split(" ")
        .filter((c) => c !== "")
        .map(strictBase64);
      if (chunks.some((c) => c === null)) {
        const b = new TextEncoder().encode(text);
        out.undecoded.push(b);
        out.items.push({ event: null, raw: b });
        continue;
      }
      const ok = chunks as Uint8Array[];
      if (ok.length !== 1) {
        const b = concat(...ok);
        out.undecoded.push(b);
        out.items.push({ event: null, raw: b });
        continue;
      }
      const raw = ok[0]!;
      try {
        const event = decodeEvent(raw);
        out.events.push(event);
        out.items.push({ event, raw });
      } catch (e) {
        if (!(e instanceof EventDecodeError)) throw e;
        out.undecoded.push(raw);
        out.items.push({ event: null, raw });
      }
      continue;
    }
    if (returned(l)) stack.pop();
  }
  return out;
}

/**
 * An event's fields as JSON-safe values: integers as decimal strings, a symbol as its text
 * ([`symbolText`]), params as an object.
 */
export function eventFieldsJson(e: FundingEvent): Record<string, unknown> {
  const conv = (v: unknown): unknown =>
    typeof v === "bigint"
      ? v.toString()
      : v instanceof Uint8Array
        ? symbolText(v)
        : typeof v === "object" && v !== null
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, conv(x)]))
          : v;
  return conv(e.fields) as Record<string, unknown>;
}
