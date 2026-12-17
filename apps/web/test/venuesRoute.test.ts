import type { MarketFunding } from "@funding/feed-client";
import { describe, expect, it, vi } from "vitest";
import { parseVenues } from "@/lib/venues/schema";

// The route with the venue table failing outright: it must still answer 200 with Phoenix's rows,
// in a body the browser's schema accepts (review finding 2: one odd row gave HTTP 500).
vi.mock("@/lib/server/funding", () => ({
  marketFunding: async (symbol: string): Promise<MarketFunding> =>
    symbol === "HYPE"
      ? { symbol, ok: false, error: "HTTP 503", fetchedAt: 1797018000 }
      : {
          symbol,
          ok: true,
          last: {
            ts: 1797015605,
            boundary: 1797015600,
            pct: "0.00122",
            wad: "12200000000000",
            late: false,
          },
          means: {
            h24: { wad: "12200000000000", count: 24, hours: 24 },
            d7: { wad: "12200000000000", count: 168, hours: 168 },
            d30: { wad: "12200000000000", count: 720, hours: 720 },
          },
          recent: [],
          missing: [],
          fetchedAt: 1797015700,
        },
}));
vi.mock("@/lib/server/venues", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/server/venues")>()),
  venuesSnapshot: async () => {
    throw new RangeError("not displayable: 1e+15");
  },
}));

describe("/api/venues", () => {
  it("answers 200 with Phoenix's rows when the venue table cannot be built", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("@/app/api/venues/route");
    const res = await GET();
    err.mockRestore();
    expect(res.status).toBe(200);
    const body = parseVenues(await res.json());
    expect(body.coingecko).toEqual({
      ok: false,
      error: "the server could not build the venue table",
    });
    const sol = body.markets.find((m) => m.symbol === "SOL")!;
    expect(sol.phoenix).toMatchObject({ ok: true, perHourWad: "12200000000000" });
    expect(sol.venues.every((v) => v.status === "no_data")).toBe(true);
    expect(body.markets.find((m) => m.symbol === "HYPE")!.phoenix.ok).toBe(false);
  });
});
