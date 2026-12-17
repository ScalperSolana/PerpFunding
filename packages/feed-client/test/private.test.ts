// Public edition: the pricing model's entry points are stubs (PRIVATE.md). The input checks the
// ticket form uses stay real.

import { describe, expect, it } from "vitest";

import {
  PrivateModelError,
  hedgeExpiry,
  hedgeRow,
  indicativeCurve,
  indicativeQuote,
  inputProblems,
  isPrivateModel,
  ticket,
  warmupAnchor,
} from "../src/index.ts";

const USDC = 1_000_000n;

describe("the private model stubs", () => {
  it("throw PrivateModelError with a link to the live view", () => {
    const calls: [() => unknown, string][] = [
      [() => warmupAnchor([]), "/app/curve"],
      [() => indicativeQuote(0n, 1n, 1_000n * USDC, 168), "/app/curve"],
      [() => indicativeCurve(0n, 0, 1_000n * USDC), "/app/curve"],
      [
        () =>
          ticket({
            side: 1n,
            notional: 1_000n * USDC,
            margin: null,
            tenor: 168,
            anchor: 0n,
            latestPrint: 0n,
          }),
        "/app/trade",
      ],
      [
        () =>
          hedgeRow(
            { subaccount: 0, symbol: "SOL", baseLots: 1n, markTicks: null, tickSize: null },
            { listed: true, latest: null, anchor: null },
          ),
        "/app/hedge",
      ],
    ];
    for (const [f, path] of calls) {
      let err: unknown;
      try {
        f();
      } catch (e) {
        err = e;
      }
      expect(isPrivateModel(err)).toBe(true);
      expect((err as PrivateModelError).live).toBe(`https://perpfunding.trade${path}`);
    }
    expect(isPrivateModel(new Error("other"))).toBe(false);
  });

  it("keep the ticket's input checks real", () => {
    expect(inputProblems(1_000n * USDC, 168)).toEqual([]);
    expect(inputProblems(1n, 168)).toHaveLength(1);
    expect(inputProblems(1_000n * USDC, 10)).toHaveLength(1);
    const last = 1_797_015_600; // a whole hour
    const e = hedgeExpiry(last);
    expect(e.prints).toBeGreaterThanOrEqual(168);
    expect(e.boundary % 86_400).toBe(0);
  });
});
