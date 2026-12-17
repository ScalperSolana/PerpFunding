import { readFileSync } from "node:fs";
import { parseRates, printToJson, type MarketHistory } from "@funding/feed-client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseSpreadPrints, parseSpreads } from "@/lib/spread/schema";

// The two routes on the fixtures of 2026-12-13, with every outside read mocked: Phoenix's cache,
// the venues cache (CoinGecko unread) and Hyperliquid's `fetch`. Each body must pass the browser's
// schema; an unknown asset must never reach Hyperliquid.

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/spread/${name}`, import.meta.url), "utf8"));
const H = 1797148800;
const NOW_MS = (H + 3000) * 1000;
const hlCalls: string[] = [];

vi.mock("@/lib/server/funding", () => ({
  marketHistory: async (symbol: string): Promise<MarketHistory> =>
    symbol === "SOL"
      ? {
          source: "phoenix-external",
          symbol,
          ok: true,
          prints: parseRates("SOL", fixture("phoenix-sol-rates.json")).map(printToJson),
          fetchedAt: H + 2900,
        }
      : { source: "phoenix-external", symbol, ok: false, error: "HTTP 503", fetchedAt: H + 2900 },
}));
vi.mock("@/lib/server/venues", () => ({
  venuesSnapshot: async () => {
    throw new Error("COINGECKO_API_KEY is not set");
  },
}));

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW_MS);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { coin: string };
    hlCalls.push(body.coin);
    if (!String(url).startsWith("https://api.hyperliquid.xyz/info")) throw new Error(String(url));
    return body.coin === "SOL"
      ? Response.json(fixture("hl-sol-funding-history.json"))
      : Response.json([]);
  });
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("/api/spreads", () => {
  it("answers SOL's paired spread, and BTC and ETH without inventing a leg", async () => {
    const { GET } = await import("@/app/api/spreads/route");
    const res = await GET();
    expect(res.status).toBe(200);
    const body = parseSpreads(await res.json());
    expect(body.markets.map((m) => m.asset)).toEqual(["SOL", "BTC", "ETH"]);
    const sol = body.markets[0]!;
    expect(sol.spread).toMatchObject({ boundary: H, rateWadPerHour: "4621700000000" });
    expect(body.coingecko).toMatchObject({ ok: false, stale: true });
    const btc = body.markets[1]!;
    expect(btc.legA).toMatchObject({ ok: false, error: "HTTP 503" });
    expect(btc.legB).toMatchObject({ ok: false });
    expect(btc.spread).toBeNull();
    expect(JSON.stringify(body)).not.toMatch(/x-cg-pro-api-key/i);
  });
});

describe("/api/spreads/{asset}/prints", () => {
  const call = async (asset: string, query = "") => {
    const { GET } = await import("@/app/api/spreads/[asset]/prints/route");
    return GET(new Request(`http://x/api/spreads/${asset}/prints${query}`), {
      params: Promise.resolve({ asset }),
    });
  };

  it("serves hourly pairs with the schema the browser checks", async () => {
    const res = await call("SOL", "?hours=8");
    expect(res.status).toBe(200);
    const body = parseSpreadPrints(await res.json());
    expect(body.hours).toBe(8);
    expect(body.counts).toEqual({ paired: 6, pending: 2 });
    expect(body.prints.at(-1)).toMatchObject({ boundary: H, status: "paired" });
  });

  it("lower case is accepted; HYPE and anything else is 404 and never reaches Hyperliquid", async () => {
    expect((await call("sol", "?hours=2")).status).toBe(200);
    const before = hlCalls.length;
    for (const a of ["HYPE", "DOGE", "SOL%22", "../x"]) {
      const res = await call(a);
      expect(res.status).toBe(404);
    }
    expect(hlCalls.length).toBe(before);
  });
});
