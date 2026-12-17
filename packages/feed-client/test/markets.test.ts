import { describe, expect, it } from "vitest";
import { DAY_S, expiriesAt, isoDate, validExpiries } from "../src/expiries.ts";
import { printFromJson, printStats, printsInWindow } from "../src/printstats.ts";
import type { Print } from "../src/types.ts";

const H = 3600;
const MIDNIGHT = 1_796_774_400; // 2026-12-09 00:00 UTC
const CAP = 4n * 10n ** 14n;

const pr = (b: number, wad: bigint): Print => ({
  ts: b + 3,
  boundary: b,
  pct: "x",
  wad,
  late: false,
});

describe("valid expiries (ADR-0004 §2, 03 §3.6 rule 4)", () => {
  it("from 00:00 UTC: 31 expiries, exactly 24 and 744 prints at the ends", () => {
    expect(MIDNIGHT % DAY_S).toBe(0);
    const xs = validExpiries(MIDNIGHT);
    expect(xs).toHaveLength(31);
    expect(xs[0]).toEqual({ boundary: MIDNIGHT + DAY_S, prints: 24 });
    expect(xs.at(-1)).toEqual({ boundary: MIDNIGHT + 31 * DAY_S, prints: 744 });
  });

  it("from 07:00 UTC: 30 expiries, 41 to 737 prints", () => {
    const xs = validExpiries(MIDNIGHT + 7 * H);
    expect(xs).toHaveLength(30);
    expect(xs[0]!.prints).toBe(41);
    expect(xs.at(-1)!.prints).toBe(737);
  });

  it("from 23:00 UTC: the expiry 1 print away is excluded, 25 is the nearest", () => {
    const xs = validExpiries(MIDNIGHT + 23 * H);
    expect(xs[0]!.prints).toBe(25);
    expect(xs.at(-1)!.prints).toBe(745 - 24);
    expect(xs).toHaveLength(30);
  });

  it("every expiry is a 00:00 UTC boundary inside [24, 744] prints", () => {
    for (let h = 0; h < 48; h++) {
      const last = MIDNIGHT + h * H;
      const xs = validExpiries(last);
      expect(xs.length === 30 || xs.length === 31).toBe(true);
      for (const x of xs) {
        expect(x.boundary % DAY_S).toBe(0);
        expect(x.prints).toBe((x.boundary - last) / H);
        expect(x.prints >= 24 && x.prints <= 744).toBe(true);
      }
    }
  });

  it("expiriesAt uses the last boundary the clock has passed", () => {
    expect(expiriesAt(MIDNIGHT + 7 * H + 59 * 60)).toEqual(validExpiries(MIDNIGHT + 7 * H));
    expect(expiriesAt(MIDNIGHT)).toEqual(validExpiries(MIDNIGHT));
  });

  it("rejects a time that is not a boundary", () => {
    expect(() => validExpiries(MIDNIGHT + 1)).toThrow(RangeError);
  });

  it("formats the date of an expiry", () => {
    expect(isoDate(MIDNIGHT + DAY_S)).toBe("2026-12-10");
  });
});

describe("print statistics", () => {
  it("counts signs, extremes and prints beyond the cap", () => {
    const ps = [
      pr(MIDNIGHT, 5n),
      pr(MIDNIGHT + H, -3n),
      pr(MIDNIGHT + 2 * H, 0n),
      pr(MIDNIGHT + 3 * H, CAP + 1n),
      pr(MIDNIGHT + 4 * H, CAP),
      pr(MIDNIGHT + 5 * H, -CAP - 7n),
      pr(MIDNIGHT + 6 * H, -CAP),
    ];
    const s = printStats(ps, CAP);
    expect(s).toMatchObject({
      count: 7,
      positive: 3,
      negative: 3,
      zero: 1,
      cappedHigh: 1,
      cappedLow: 1,
    });
    expect(s.min?.boundary).toBe(MIDNIGHT + 5 * H);
    expect(s.max?.boundary).toBe(MIDNIGHT + 3 * H);
  });

  it("an exact tie keeps the earliest print as min and max", () => {
    const s = printStats([pr(MIDNIGHT, 2n), pr(MIDNIGHT + H, 2n)], CAP);
    expect(s.min?.boundary).toBe(MIDNIGHT);
    expect(s.max?.boundary).toBe(MIDNIGHT);
  });

  it("no prints: zero counts, null extremes", () => {
    expect(printStats([], CAP)).toMatchObject({ count: 0, min: null, max: null });
  });

  it("windows by boundary, end inclusive, start exclusive", () => {
    const ps = Array.from({ length: 30 }, (_, i) => pr(MIDNIGHT + i * H, BigInt(i)));
    const w = printsInWindow(ps, MIDNIGHT + 29 * H, 24);
    expect(w).toHaveLength(24);
    expect(w[0]!.boundary).toBe(MIDNIGHT + 6 * H);
  });

  it("parses a print's JSON form and refuses a non-integer WAD", () => {
    const j = { ts: 1, boundary: 0, pct: "0.001", wad: "-10000000000000", late: false };
    expect(printFromJson(j).wad).toBe(-10_000_000_000_000n);
    expect(() => printFromJson({ ...j, wad: "1.5" })).toThrow(RangeError);
  });
});
