import { describe, expect, it } from "vitest";
import { meanOver, missingHours, nextBoundary, boundaryAt, summarize } from "../src/stats.ts";
import { pct, signedPct, simpleAnnual } from "../src/format.ts";
import type { Print } from "../src/types.ts";

const H = 3600;
const B0 = 1_796_536_800; // a boundary
const pr = (i: number, wad: bigint): Print => ({
  ts: B0 + i * H + 1,
  boundary: B0 + i * H,
  pct: "x",
  wad,
  late: false,
});

describe("means", () => {
  it("averages the prints inside the window, truncating toward zero", () => {
    const ps = [pr(0, 100n), pr(1, 200n), pr(2, 301n)];
    expect(meanOver(ps, B0 + 2 * H, 2)).toEqual({ wad: "250", count: 2, hours: 2 });
    expect(meanOver(ps, B0 + 2 * H, 3)).toEqual({ wad: "200", count: 3, hours: 3 });
    expect(meanOver([pr(0, -7n), pr(1, 0n)], B0 + H, 2).wad).toBe("-3");
  });

  it("reports an empty window as null with a zero count, never as 0", () => {
    expect(meanOver([pr(0, 5n)], B0 + 10 * H, 3)).toEqual({ wad: null, count: 0, hours: 3 });
  });

  it("counts missing hours rather than filling them", () => {
    const ps = [pr(0, 1n), pr(3, 1n)];
    expect(missingHours(ps)).toEqual([B0 + H, B0 + 2 * H]);
    expect(meanOver(ps, B0 + 3 * H, 24).count).toBe(2);
  });
});

describe("summarize", () => {
  it("keeps the last 168 prints and the last print", () => {
    const ps = Array.from({ length: 200 }, (_, i) => pr(i, BigInt(i)));
    const s = summarize("SOL", ps, 123);
    expect(s.recent).toHaveLength(168);
    expect(s.recent[0]?.boundary).toBe(B0 + 32 * H);
    expect(s.last.wad).toBe("199");
    expect(s.means.h24.count).toBe(24);
    expect(s.means.d7.count).toBe(168);
    expect(s.means.d30.count).toBe(200);
  });

  it("refuses an empty series", () => {
    expect(() => summarize("SOL", [], 0)).toThrow(/no prints/);
  });
});

describe("boundaries", () => {
  it("floors to the hour and steps to the next", () => {
    expect(boundaryAt(B0 + 59)).toBe(B0);
    expect(nextBoundary(B0)).toBe(B0 + H);
    expect(nextBoundary(B0 + 3599)).toBe(B0 + H);
  });
});

describe("format", () => {
  it("prints WAD as percent with half-away-from-zero rounding", () => {
    expect(pct(13_670_000_000_000n, 6)).toBe("0.001367");
    expect(pct(12_500_000_000_000n, 5)).toBe("0.00125");
    expect(pct(12_500_000_000_000n, 4)).toBe("0.0013");
    expect(pct(-12_500_000_000_000n, 4)).toBe("-0.0013");
    expect(pct(-1n, 6)).toBe("0.000000");
    expect(pct(10n ** 16n * 123n, 0)).toBe("123");
  });

  it("signs with + and a true minus", () => {
    expect(signedPct(13_670_000_000_000n, 6)).toBe("+0.001367");
    expect(signedPct(-13_670_000_000_000n, 6)).toBe("−0.001367");
    expect(signedPct(0n, 6)).toBe("0.000000");
  });

  it("annualises by × 8,760 without compounding", () => {
    // 0.00125 %/h × 8,760 = 10.95 % a year, simple.
    expect(pct(simpleAnnual(12_500_000_000_000n), 2)).toBe("10.95");
  });
});

describe("snapshot schema", () => {
  it("accepts a summarized market and refuses a numeric WAD", async () => {
    const { parseSnapshot } = await import("../src/schema.ts");
    const s = summarize("SOL", [pr(0, 5n), pr(1, -5n)], 9);
    const snap = { source: "phoenix-external", generatedAt: 9, markets: [s] };
    expect(parseSnapshot(JSON.parse(JSON.stringify(snap))).markets[0]?.symbol).toBe("SOL");
    const bad = JSON.parse(JSON.stringify(snap));
    bad.markets[0].last.wad = 5;
    expect(() => parseSnapshot(bad)).toThrow();
  });
});
