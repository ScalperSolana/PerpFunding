import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  HL_PAGE_ROWS,
  fundingHistoryBody,
  isHlCoin,
  parseFundingHistory,
} from "@/lib/spread/hyperliquid";
import { createHyperliquidSource, mergePrints } from "@/lib/spread/source";

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/spread/${name}`, import.meta.url), "utf8"));

// Hyperliquid's answer read on 2026-12-13 for SOL, six settled hours.
const HL_SOL = fixture("hl-sol-funding-history.json") as {
  coin: string;
  fundingRate: string;
  premium: string;
  time: number;
}[];
const H = 1797148800;

describe("Hyperliquid fundingHistory parsing", () => {
  it("floors each time to its hour and converts the fraction exactly", () => {
    const p = parseFundingHistory("SOL", HL_SOL);
    expect(p).toHaveLength(6);
    expect(p.at(-1)).toEqual({
      timeMs: 1797148800019,
      boundary: H,
      fraction: "0.0000074083",
      wad: 7_408_300_000_000n,
      observedAt: H,
      late: false,
    });
    expect(p[0]!.wad).toBe(12_500_000_000_000n);
    expect(p.every((x) => x.boundary % 3600 === 0)).toBe(true);
  });

  it("flags a print settled 300 s or more after its hour as late", () => {
    const late = [{ ...HL_SOL[0]!, time: (H + 300) * 1000 }];
    expect(parseFundingHistory("SOL", late)[0]!.late).toBe(true);
    const ok = [{ ...HL_SOL[0]!, time: (H + 299) * 1000 }];
    expect(parseFundingHistory("SOL", ok)[0]!.late).toBe(false);
  });

  it("keeps a negative rate's sign (Hyperliquid: positive means longs pay)", () => {
    const neg = [{ ...HL_SOL[0]!, fundingRate: "-0.0000031" }];
    expect(parseFundingHistory("SOL", neg)[0]!.wad).toBe(-3_100_000_000_000n);
  });

  it("refuses another coin, a float, an exponent, >18 decimals, or out-of-order times", () => {
    expect(() => parseFundingHistory("SOL", [{ ...HL_SOL[0]!, coin: "BTC" }])).toThrow(/got BTC/);
    expect(() => parseFundingHistory("SOL", [{ ...HL_SOL[0]!, fundingRate: 0.0000125 }])).toThrow();
    expect(() => parseFundingHistory("SOL", [{ ...HL_SOL[0]!, fundingRate: "1.25e-5" }])).toThrow();
    expect(() =>
      parseFundingHistory("SOL", [{ ...HL_SOL[0]!, fundingRate: "0.0000000000000000001" }]),
    ).toThrow(/18 decimals/);
    expect(() => parseFundingHistory("SOL", [HL_SOL[1], HL_SOL[0]])).toThrow(/not increasing/);
    expect(() => parseFundingHistory("SOL", { error: "x" })).toThrow(/invalid response/);
  });

  it("keeps two rows inside one hour for pairing to mark, never sums them", () => {
    const two = [HL_SOL[0]!, { ...HL_SOL[0]!, time: HL_SOL[0]!.time + 60_000 }];
    const p = parseFundingHistory("SOL", two);
    expect(p.map((x) => x.boundary)).toEqual([p[0]!.boundary, p[0]!.boundary]);
  });

  it("asks for one coin of the whitelist; HYPE is off", () => {
    expect(fundingHistoryBody("SOL", 1)).toBe(
      '{"type":"fundingHistory","coin":"SOL","startTime":1}',
    );
    expect(isHlCoin("ETH")).toBe(true);
    expect(isHlCoin("HYPE")).toBe(false);
  });
});

describe("Hyperliquid cache", () => {
  const rowAt = (boundary: number, rate = "0.0000125") => ({
    coin: "SOL",
    fundingRate: rate,
    premium: "0",
    time: boundary * 1000 + 20,
  });

  function harness(start: number) {
    let t = start;
    const bodies: { startTime: number }[] = [];
    let answer: (startMs: number) => unknown = () => [];
    let fail = false;
    const f = (async (_url: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body)) as { startTime: number };
      bodies.push(b);
      if (fail) return new Response("no", { status: 502 });
      return Response.json(answer(b.startTime));
    }) as unknown as typeof fetch;
    const src = createHyperliquidSource({ fetch: f, now: () => t });
    return {
      src,
      bodies,
      setNow: (x: number) => (t = x),
      setAnswer: (a: (startMs: number) => unknown) => (answer = a),
      setFail: (x: boolean) => (fail = x),
    };
  }

  it("pages through a 500-row answer, then asks only for newer rows once an hour", async () => {
    const now = H + 100;
    const h = harness(now);
    const first = now - 31 * 86_400;
    // 744 hourly rows from 31 days back to now, served 500 at a time from startTime on.
    const all = Array.from({ length: 744 }, (_, i) =>
      rowAt(Math.ceil(first / 3600) * 3600 + i * 3600),
    );
    h.setAnswer((s) => all.filter((r) => r.time >= s).slice(0, HL_PAGE_ROWS));
    const a = await h.src.history("SOL");
    expect(h.bodies).toHaveLength(2);
    expect(a.ok && a.prints.length).toBeGreaterThan(700);
    expect(a.ok && a.prints.at(-1)!.boundary).toBe(H);
    // Same hour: served from the cache.
    await h.src.history("SOL");
    expect(h.bodies).toHaveLength(2);
    // Next hour: one request from after the last row kept.
    h.setNow(H + 3600 + 10);
    h.setAnswer(() => [rowAt(H + 3600)]);
    const b = await h.src.history("SOL");
    expect(h.bodies).toHaveLength(3);
    expect(h.bodies[2]!.startTime).toBe(all.at(-1)!.time + 1);
    expect(b.ok && b.prints.at(-1)!.boundary).toBe(H + 3600);
  });

  it("keeps the last good series, marked stale, when a read fails; retries after 30 s", async () => {
    const h = harness(H + 100);
    h.setAnswer(() => [rowAt(H)]);
    await h.src.history("SOL");
    h.setNow(H + 3600 + 10);
    h.setFail(true);
    const s = await h.src.history("SOL");
    expect(s).toMatchObject({ ok: true, staleReason: "api.hyperliquid.xyz/info: HTTP 502" });
    const n = h.bodies.length;
    h.setNow(H + 3600 + 20);
    await h.src.history("SOL");
    expect(h.bodies).toHaveLength(n);
    h.setNow(H + 3600 + 41);
    await h.src.history("SOL");
    expect(h.bodies).toHaveLength(n + 1);
  });

  it("answers ok:false with the reason before any good read", async () => {
    const h = harness(H);
    h.setFail(true);
    expect(await h.src.history("BTC")).toMatchObject({ ok: false, coin: "BTC" });
  });

  it("merge drops a row read twice and rows older than the cutoff", () => {
    const p = parseFundingHistory("SOL", [rowAt(H - 3600), rowAt(H)]);
    expect(mergePrints(p, p, 0)).toHaveLength(2);
    expect(mergePrints(p, [], H - 3600)).toHaveLength(1);
  });
});
