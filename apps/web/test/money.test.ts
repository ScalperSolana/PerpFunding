import { describe, expect, it } from "vitest";
import { usdcFloor } from "../lib/money";

describe("limits shown rounded down (review L4)", () => {
  it("never reads above the limit", () => {
    expect(usdcFloor(1_234_567_000n, 0)).toBe("1,234");
    expect(usdcFloor(1_234_567_000n, 2)).toBe("1,234.56");
    expect(usdcFloor(999_999n, 2)).toBe("0.99");
    expect(usdcFloor(5_000_000n, 2)).toBe("5.00");
  });
});
