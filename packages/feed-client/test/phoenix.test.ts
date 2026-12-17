import { describe, expect, it } from "vitest";
import { FeedError, parseRates, ratesUrl } from "../src/phoenix.ts";

const body = (rates: unknown[], symbol = "SOL") => ({ marketId: 1, symbol, rates });

describe("parseRates", () => {
  it("converts percent per hour to WAD exactly and floors to the boundary", () => {
    const p = parseRates(
      "SOL",
      body([
        { timestamp: 1796540401, fundingRatePercentage: "0.001367" },
        { timestamp: 1796544000, fundingRatePercentage: "-0.0004" },
      ]),
    );
    expect(p).toHaveLength(2);
    expect(p[0]).toEqual({
      ts: 1796540401,
      boundary: 1796540400,
      pct: "0.001367",
      wad: 13_670_000_000_000n,
      late: false,
    });
    expect(p[1]?.wad).toBe(-4_000_000_000_000n);
  });

  it("flags a print settled 300 s or more after its boundary as late (05 §5.7)", () => {
    const p = parseRates(
      "SOL",
      body([
        { timestamp: 1786507200 + 299, fundingRatePercentage: "0.001" },
        { timestamp: 1786510800 + 982, fundingRatePercentage: "0.001" },
      ]),
    );
    expect(p.map((x) => x.late)).toEqual([false, true]);
  });

  it("refuses a numeric rate, a missing field and a wrong symbol", () => {
    expect(() => parseRates("SOL", body([{ timestamp: 1, fundingRatePercentage: 0.001 }]))).toThrow(
      FeedError,
    );
    expect(() => parseRates("SOL", body([{ timestamp: 1 }]))).toThrow(FeedError);
    expect(() => parseRates("SOL", body([], "BTC"))).toThrow(/asked for SOL/);
    expect(() => parseRates("SOL", { rates: [] })).toThrow(FeedError);
  });

  it("refuses out-of-order timestamps and two prints in one hour", () => {
    expect(() =>
      parseRates(
        "SOL",
        body([
          { timestamp: 7200, fundingRatePercentage: "0.001" },
          { timestamp: 3600, fundingRatePercentage: "0.001" },
        ]),
      ),
    ).toThrow(/not increasing/);
    expect(() =>
      parseRates(
        "SOL",
        body([
          { timestamp: 3601, fundingRatePercentage: "0.001" },
          { timestamp: 3605, fundingRatePercentage: "0.001" },
        ]),
      ),
    ).toThrow(/two prints/);
  });
});

describe("ratesUrl", () => {
  it("uses the /rates route with millisecond bounds", () => {
    expect(ratesUrl({ symbol: "BTC", startMs: 1000, endMs: 2000, limit: 10 })).toBe(
      "https://perp-api.phoenix.trade/v1/funding/BTC/rates?startTime=1000&endTime=2000&limit=10",
    );
  });

  it("refuses SOL-PERP style symbols and bad limits", () => {
    expect(() => ratesUrl({ symbol: "SOL-PERP", startMs: 0, endMs: 1, limit: 1 })).toThrow();
    expect(() => ratesUrl({ symbol: "SOL", startMs: 0, endMs: 1, limit: 10_001 })).toThrow();
  });
});
