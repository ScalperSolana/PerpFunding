// CU limits (09 §9.5, 06 §6.5 "Compute"): the table and 1,500 per pending print beyond the first.

import { describe, expect, it } from "vitest";

import { COMPUTE_BUDGET_PROGRAM, TAG } from "../src/constants.ts";
import { computeBudget, cuLimit } from "../src/cu.ts";

describe("cu", () => {
  it("requests 09 §9.5's limits", () => {
    expect(cuLimit(TAG.syncMarket)).toBe(20_000);
    // Provisional until C1 (Q95 (a), R7-02): above 09 §9.5's 150,000.
    expect(cuLimit(TAG.openPosition)).toBe(200_000);
    expect(cuLimit(TAG.closePosition)).toBe(180_000);
    expect(cuLimit(TAG.liquidatePosition)).toBe(100_000);
    expect(cuLimit(TAG.settlePosition)).toBe(80_000);
    expect(cuLimit(TAG.claimPosition)).toBe(80_000);
    expect(cuLimit(TAG.depositLiquidity)).toBe(150_000);
    expect(cuLimit(TAG.withdrawLiquidity)).toBe(216_000);
    expect(cuLimit(TAG.addMargin)).toBe(80_000);
    expect(cuLimit(TAG.removeMargin)).toBe(80_000);
  });

  it("adds 1,500 per pending print beyond the first, at 0, 1, 2 and 48", () => {
    expect([0, 1, 2, 48].map((p) => cuLimit(TAG.syncMarket, p))).toEqual([
      20_000, 20_000, 21_500, 90_500,
    ]);
    expect(cuLimit(TAG.closePosition, 48)).toBe(180_000 + 47 * 1_500);
    // claim_position does not sync (09 §9.2: no SRC).
    expect(cuLimit(TAG.claimPosition, 48)).toBe(80_000);
  });

  it("covers every tag of 09 §9.2 as funding_client::cu does (the vectors pin each row)", () => {
    // The admin instructions (the CLI's) at 200,000 with no per-print term; freeze_market syncs.
    expect(cuLimit(TAG.initConfig, 48)).toBe(200_000);
    expect(cuLimit(TAG.sweepProtocolFees)).toBe(200_000);
    expect(cuLimit(TAG.freezeMarket)).toBe(20_000);
    expect(cuLimit(TAG.freezeMarket, 3)).toBe(23_000);
  });

  it("adds 1,950 per bump below 255 of the account a deposit or an open creates (R7-02)", () => {
    expect(cuLimit(TAG.openPosition, 1, 255)).toBe(200_000);
    expect(cuLimit(TAG.openPosition, 1, 253)).toBe(203_900);
    expect(cuLimit(TAG.depositLiquidity, 3, 242)).toBe(150_000 + 2 * 1_500 + 13 * 1_950);
    // Only those two create an account.
    expect(cuLimit(TAG.withdrawLiquidity, 1, 200)).toBe(216_000);
    expect(() => cuLimit(TAG.openPosition, 1, 256)).toThrow(RangeError);
  });

  it("has no limit for a tag 09 §9.2 does not define", () => {
    expect(() => cuLimit(24)).toThrow(RangeError);
    expect(() => cuLimit(-1)).toThrow(RangeError);
  });

  it("encodes SetComputeUnitLimit, and a price only when given", () => {
    const [limit, ...rest] = computeBudget(21_500);
    expect(rest).toEqual([]);
    expect(limit!.programAddress).toBe(COMPUTE_BUDGET_PROGRAM);
    expect([...(limit!.data ?? [])]).toEqual([2, 0xfc, 0x53, 0, 0]);
    const both = computeBudget(20_000, 1_000_000n);
    expect([...(both[1]!.data ?? [])]).toEqual([3, 0x40, 0x42, 0x0f, 0, 0, 0, 0, 0]);
    expect(() => computeBudget(0)).toThrow(RangeError);
  });
});
