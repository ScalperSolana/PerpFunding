import { usdc, signedPct } from "@funding/feed-client";
import { describe, expect, it } from "vitest";
import { shownSign } from "../lib/sign";

describe("shownSign", () => {
  it("is neutral for an amount that rounds to zero", () => {
    expect(shownSign(usdc(-40n, 4, true))).toBe(0);
    expect(shownSign(usdc(40n, 4, true))).toBe(0);
    expect(shownSign(usdc(0n, 2, true))).toBe(0);
  });
  it("follows the shown sign otherwise", () => {
    expect(shownSign(usdc(-413_600n, 4, true))).toBe(-1);
    expect(shownSign(usdc(386_000n, 4, true))).toBe(1);
    expect(shownSign(signedPct(13_520_000_000_000n, 6))).toBe(1);
    expect(shownSign(signedPct(-13_020_000_000_000n, 6))).toBe(-1);
    expect(shownSign(signedPct(-1n, 6))).toBe(0);
  });
});
