import { describe, expect, it } from "vitest";
import { parseMarkets, parsePrints } from "@/lib/marketsApi";

const env = { slot: "10", blockTime: 1, indexerSlot: "9", clusterSlot: "12", stale: false };
const market = {
  symbol: "SOL",
  latest: { k: 24, raw: "500000000000000", effective: "400000000000000", source: "onchain" },
  mean24h: { value: "12000000000000", prints: 24, source: "onchain" },
  mean7d: null,
  mean30d: null,
  validExpiries: [1_766_016_000],
  extra: "ignored",
};

describe("funding API parsing (task 10)", () => {
  it("reads means, the latest raw and effective print and the expiries as bigints", () => {
    const r = parseMarkets({ ...env, data: [market] });
    expect(r.stale).toBe(false);
    const m = r.data[0]!;
    expect(m.latest).toEqual({ k: 24, raw: 500_000_000_000_000n, effective: 400_000_000_000_000n });
    expect(m.mean24h).toEqual({ value: 12_000_000_000_000n, prints: 24 });
    expect(m.mean7d).toBeNull();
    expect(m.validExpiries).toEqual([1_766_016_000]);
  });

  it("carries the indexer-behind flag", () => {
    expect(parseMarkets({ ...env, stale: true, data: [] }).stale).toBe(true);
  });

  it("refuses a rate that is not a decimal integer string", () => {
    expect(() =>
      parseMarkets({ ...env, data: [{ ...market, mean24h: { value: "1.5", prints: 1 } }] }),
    ).toThrow();
    expect(() =>
      parseMarkets({ ...env, data: [{ ...market, latest: { k: 1, raw: 5, effective: "5" } }] }),
    ).toThrow();
  });

  it("reads a print history", () => {
    const r = parsePrints({
      ...env,
      lastK: 2,
      index: "0",
      data: {
        source: "onchain",
        prints: [
          {
            k: 1,
            boundary: 3600,
            raw: "-7",
            effective: "-7",
            indexAfter: "-7",
            interpolated: false,
            slot: "1",
            signature: "s",
          },
        ],
      },
    });
    expect(r.data).toEqual([{ k: 1, boundary: 3600, raw: -7n, effective: -7n }]);
  });
});
