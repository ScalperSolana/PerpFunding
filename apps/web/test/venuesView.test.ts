import { readFileSync } from "node:fs";
import type { MarketFunding, MarketFundingOk } from "@funding/feed-client";
import { CONFIG_FLAG, MARKET_FLAG, type Market } from "@funding/sdk";
import { describe, expect, it } from "vitest";
import { createVenuesSource } from "@/lib/venues/source";
import type { VenueMarketTable, VenuesSnapshot } from "@/lib/venues/model";
import { parseVenues } from "@/lib/venues/schema";
import {
  DIVERGENCE_WAD,
  compactUsd,
  defaultMarket,
  diverges,
  divergingCount,
  intervalLabel,
  intervalSentence,
  lockState,
  nativeLabel,
  nativePercent,
  roundDecimal,
  signedPercent,
  usdPrice,
  widestGap,
} from "@/lib/venues/view";

// The recorded answers of venues.test.ts (2026-12-11 ~19:45 UTC), served by a fake fetch, so the
// snapshot below is exactly what /api/venues would send.
const dir = new URL("./fixtures/venues/", import.meta.url);
const fixture = (name: string): unknown =>
  (JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { body: unknown }).body;
const NOW = 1797018400;

function fakeFetch(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const u = new URL(String(input));
    let body: unknown;
    if (u.pathname.endsWith("/derivatives")) body = fixture("cg-derivatives.json");
    else if (u.pathname.endsWith("/simple/price")) body = fixture("cg-simple-price.json");
    else if (u.pathname.endsWith("/fundingInfo")) body = fixture("binance-fundingInfo.json");
    else if (u.pathname.includes("instruments-info")) {
      body = fixture(`bybit-instruments-${u.searchParams.get("symbol")}.json`);
    } else if (u.pathname.includes("funding-rate")) {
      body = fixture(`okx-funding-rate-${u.searchParams.get("instId")}.json`);
    } else return new Response("not found", { status: 404 });
    return Response.json(body);
  }) as typeof fetch;
}

function phoenixAt(symbol: string, wad: string): MarketFundingOk {
  const last = { ts: 1797015605, boundary: 1797015600, pct: "0.00122", wad, late: false };
  const mean = { wad, count: 1, hours: 24 };
  return {
    symbol,
    ok: true,
    last,
    means: { h24: mean, d7: { ...mean, hours: 168 }, d30: { ...mean, hours: 720 } },
    recent: [last],
    missing: [],
    fetchedAt: 1797015700,
  };
}

async function snapshot(
  opts: {
    key?: string | undefined;
    fetch?: typeof fetch;
    phoenix?: (s: string) => MarketFunding;
  } = {},
): Promise<VenuesSnapshot> {
  const src = createVenuesSource({
    fetch: opts.fetch ?? fakeFetch(),
    now: () => NOW,
    apiKey: () => ("key" in opts ? opts.key : "test-key"),
    phoenix: async (s) => (opts.phoenix ? opts.phoenix(s) : phoenixAt(s, "12200000000000")),
  });
  return src.snapshot();
}

/** Through JSON and back, as the browser receives it. */
const wire = (s: VenuesSnapshot): unknown => JSON.parse(JSON.stringify(s));

describe("/api/venues schema", () => {
  it("accepts the snapshot built from the recorded answers, unchanged", async () => {
    const s = await snapshot();
    expect(s.coingecko.ok).toBe(true);
    expect(parseVenues(wire(s))).toEqual(s);
    const sol = s.markets.find((m) => m.symbol === "SOL")!;
    expect(sol.venues.every((v) => v.status === "quoted")).toBe(true);
    expect(sol.phoenixMarket?.oiUsd).toBe("4528522.06");
  });

  it("accepts the no-key state, Phoenix unread and every row status", async () => {
    const noKey = await snapshot({ key: undefined });
    expect(noKey.coingecko).toEqual({ ok: false, error: "COINGECKO_API_KEY is not set" });
    expect(noKey.markets[0]!.venues[0]!.status).toBe("no_data");
    expect(parseVenues(wire(noKey))).toEqual(noKey);

    const down = await snapshot({
      phoenix: (s) => ({ symbol: s, ok: false, error: "HTTP 503", fetchedAt: NOW }),
    });
    expect(down.markets[0]!.phoenix).toMatchObject({ ok: false });
    expect(parseVenues(wire(down))).toEqual(down);

    // not quoted and invalid rows
    const rows = (fixture("cg-derivatives.json") as Record<string, unknown>[])
      .filter((r) => !(r.exchange_id === "binance_futures" && r.symbol === "SOLUSDT"))
      .map((r) =>
        r.exchange_id === "bybit" && r.symbol === "SOLUSDT" ? { ...r, funding_rate: "x" } : r,
      );
    const odd = await snapshot({
      fetch: (async (input: RequestInfo | URL) =>
        new URL(String(input)).pathname.endsWith("/derivatives")
          ? Response.json(rows)
          : fakeFetch()(input)) as typeof fetch,
    });
    const sol = odd.markets.find((m) => m.symbol === "SOL")!;
    expect(sol.venues.map((v) => v.status).slice(0, 2)).toEqual(["not_quoted", "invalid"]);
    expect(parseVenues(wire(odd))).toEqual(odd);
  });

  it("accepts a stale snapshot: the last good read with its reason", async () => {
    let fail = false;
    let t = NOW;
    const f = fakeFetch();
    const src = createVenuesSource({
      fetch: (async (input: RequestInfo | URL) =>
        fail ? new Response("down", { status: 502 }) : f(input)) as typeof fetch,
      now: () => t,
      apiKey: () => "test-key",
      phoenix: async (s) => phoenixAt(s, "12200000000000"),
    });
    await src.snapshot();
    fail = true;
    t += 3600;
    const s = await src.snapshot();
    expect(s.coingecko).toMatchObject({ ok: true, fetchedAt: NOW });
    expect(s.coingecko.ok && s.coingecko.staleReason).toMatch(/HTTP 502/);
    expect(parseVenues(wire(s))).toEqual(s);
  });

  it("rejects a body that is not the snapshot", async () => {
    const s = wire(await snapshot()) as Record<string, unknown>;
    expect(() => parseVenues({ ...s, attribution: "x" })).toThrow();
    expect(() => parseVenues({ ...s, markets: [{ symbol: "SOL" }] })).toThrow();
    const bad = JSON.parse(JSON.stringify(s)) as VenuesSnapshot;
    const v = bad.markets[0]!.venues[0]!;
    if (v.status === "quoted") (v as { perHourWad: string }).perHourWad = "1.5";
    expect(() => parseVenues(bad)).toThrow();
  });
});

describe("divergence and the default market", () => {
  const table = (symbol: string, gaps: (string | null)[]): VenueMarketTable =>
    ({
      symbol,
      venues: gaps.map((g, i) =>
        g === "nq"
          ? { venue: "okx", name: "OKX", ticker: "T", status: "not_quoted" }
          : {
              venue: "binance",
              name: `V${i}`,
              ticker: "T",
              status: "quoted",
              gapPerHourWad: g,
            },
      ),
    }) as unknown as VenueMarketTable;

  it("flags a gap strictly wider than 0.001 %/h, either sign", () => {
    expect(DIVERGENCE_WAD).toBe(10_000_000_000_000n); // 1e-5 of notional per hour
    expect(diverges(DIVERGENCE_WAD)).toBe(false);
    expect(diverges(DIVERGENCE_WAD + 1n)).toBe(true);
    expect(diverges(-DIVERGENCE_WAD - 1n)).toBe(true);
    expect(diverges(0n)).toBe(false);
  });

  it("finds each market's widest |gap| and opens on the widest market", () => {
    const sol = table("SOL", ["-130000000000", "nq"]);
    const btc = table("BTC", ["5000000000000", "-12000000000000"]);
    const hype = table("HYPE", [null, "nq"]);
    expect(widestGap(sol)).toBe(130000000000n);
    expect(widestGap(btc)).toBe(12000000000000n);
    expect(widestGap(hype)).toBeNull();
    expect(divergingCount(btc)).toBe(1);
    expect(defaultMarket([sol, btc, hype], "SOL")).toBe("BTC");
    expect(defaultMarket([hype], "SOL")).toBe("SOL");
    // A tie keeps the list's order.
    expect(defaultMarket([table("ETH", ["7"]), table("BTC", ["-7"])], "SOL")).toBe("ETH");
  });

  it("prefers a market open for trading, and falls back when none has a gap", () => {
    const sol = table("SOL", ["130000000000"]);
    const btc = table("BTC", ["-12000000000000", "5000000000000"]);
    const hype = table("HYPE", [null, "nq"]);
    expect(defaultMarket([sol, btc, hype], "SOL", new Set(["SOL", "ETH"]))).toBe("SOL");
    expect(defaultMarket([sol, btc], "SOL", new Set())).toBe("BTC");
    expect(defaultMarket([sol, btc, hype], "SOL", new Set(["HYPE"]))).toBe("BTC");
    expect(defaultMarket([hype], "ETH", new Set(["HYPE"]))).toBe("ETH");
  });

  it("opens on the widest market of the recorded snapshot", async () => {
    const s = await snapshot();
    const widths = s.markets.map((m) => [m.symbol, widestGap(m)] as const);
    const max = widths.reduce((a, b) => ((b[1] ?? -1n) > (a[1] ?? -1n) ? b : a));
    expect(defaultMarket(s.markets, "SOL")).toBe(max[0]);
  });
});

describe('the "Why per hour" sentence', () => {
  it("names each venue's interval in use, with the symbols that differ", async () => {
    const s = await snapshot();
    expect(intervalSentence(s.markets)).toBe(
      "Phoenix, Hyperliquid, Pacifica and Backpack every hour; Binance, Bybit and OKX every 8 hours (Binance every 4 hours for HYPE)",
    );
  });

  it("leaves out assumed intervals and says nothing without a quoted venue", () => {
    const m = (venues: unknown[]) => ({ symbol: "SOL", venues }) as unknown as VenueMarketTable;
    const q = (name: string, minutes: number, verified = true) => ({
      name,
      status: "quoted",
      interval: { minutes, verified },
    });
    expect(intervalSentence([m([{ name: "OKX", status: "no_data" }])])).toBeNull();
    expect(intervalSentence([m([q("OKX", 480, false), q("Bybit", 240)])])).toBe(
      "Phoenix every hour; Bybit every 4 hours",
    );
  });
});

describe("formatting", () => {
  it("rounds decimals exactly, half away from zero", () => {
    expect(roundDecimal("0.0012435601350151006", 6)).toBe("0.001244");
    expect(roundDecimal("-0.0000004", 6)).toBe("0.000000");
    expect(roundDecimal("-0.0000005", 6)).toBe("-0.000001");
    expect(roundDecimal("12.5", 0)).toBe("13");
    expect(roundDecimal("0.99996", 4)).toBe("1.0000");
    expect(() => roundDecimal("1e-5", 4)).toThrow();
  });

  it("writes a venue's own rate as the research note does: 0.0100 % / 8 h, 0.00125 % / 1 h", () => {
    expect(nativePercent("0.01")).toBe("0.0100");
    expect(nativePercent("0.00125")).toBe("0.00125");
    expect(nativePercent("0.0022")).toBe("0.0022");
    expect(nativePercent("0.0012435601350151006")).toBe("0.001244");
    expect(nativePercent("-0.0050613")).toBe("−0.005061");
    expect(nativePercent("1e-5")).toBe("1e-5");
    expect(nativeLabel("0.01", 480)).toBe("0.0100 % / 8 h");
    expect(nativeLabel("0.00125", 60)).toBe("0.00125 % / 1 h");
    expect(intervalLabel(240)).toBe("4 h");
    expect(intervalLabel(30)).toBe("30 min");
  });

  it("writes USD and signed percentages", () => {
    expect(compactUsd("587339045.12")).toBe("$587.3 M");
    expect(compactUsd("4708618")).toBe("$4.71 M");
    expect(compactUsd("190097.57")).toBe("$190.1 k");
    expect(compactUsd("1200000000")).toBe("$1.20 B");
    expect(compactUsd("812")).toBe("$812");
    expect(usdPrice("56.18332789")).toBe("$56.18");
    expect(usdPrice("91234.5")).toBe("$91,234.50");
    expect(usdPrice("0.43125")).toBe("$0.4313");
    expect(signedPercent("0.008767")).toBe("+0.0088%");
    expect(signedPercent("-0.124666")).toBe("−0.1247%");
    expect(signedPercent("0.00001")).toBe("0.0000%");
    expect(signedPercent("-5.4778", 2)).toBe("−5.48%");
  });
});

describe("Lock this rate", () => {
  const G = 1_797_001_200n; // 2026-12-11 15:00 UTC
  const USDC = 1_000_000n;
  const MIN_NAV = 100_000n * USDC; // min_nav_to_open of the C1 devnet markets
  /** A pool that takes an open: NAV above the minimum, room on both sides. */
  const healthy = { nav: 150_000n * USDC, maxLong: 10_000n * USDC, maxShort: 10_000n * USDC };
  const market = (over: Partial<Market> = {}) =>
    ({
      status: "Live",
      flags: 0,
      genesisBoundary: G,
      lastK: 30,
      openPositions: 0,
      params: { warmupPrints: 24, minNavToOpen: MIN_NAV, ...over.params },
      ...over,
    }) as unknown as Market;
  const fresh = G + 3600n * 30n + 60n;
  const chain = (m: Market | null, now = fresh, flags = 0) => ({
    now,
    config: { flags },
    market: m,
  });
  const ok = { stale: false, error: null, math: "ready" as const, pool: healthy };
  const live = { mvp: true, network: "devnet", ...ok };

  it("links to the ticket for the market, with no side, when it takes new positions", () => {
    const s = lockState("SOL", { ...live, chain: chain(market()) });
    expect(s).toEqual({ kind: "open", href: "/app/trade?market=SOL" });
    expect(JSON.stringify(s)).not.toMatch(/side/);
    // Late (the hour's print landing): still the link; the ticket holds the open itself.
    expect(lockState("SOL", { ...live, chain: chain(market(), G + 3600n * 31n + 60n) }).kind).toBe(
      "open",
    );
  });

  it("keeps a warm-up market closed while its hour's print is pending", () => {
    // marketState names it "Late" between the boundary and the print; the link must stay off.
    const s = lockState("SOL", {
      ...live,
      chain: chain(market({ status: "Warmup", lastK: 6 }), G + 3600n * 7n + 60n),
    });
    expect(s).toMatchObject({ kind: "closed", sub: "warm-up: 6 of 24 prints" });
  });

  it("says when a market in warm-up opens: genesis + 24 prints", () => {
    const s = lockState("ETH", {
      ...live,
      chain: chain(market({ status: "Warmup", lastK: 6 }), G + 3600n * 6n + 60n),
    });
    expect(s).toEqual({
      kind: "closed",
      text: "Opens for trading about 15:00 UTC, 12 Dec",
      sub: "warm-up: 6 of 24 prints",
    });
  });

  it("is never a link for HYPE, before launch, without a market, or when not taking positions", () => {
    expect(lockState("HYPE", { ...ok, mvp: false, network: "devnet", chain: null })).toMatchObject({
      kind: "closed",
      sub: "external history only",
    });
    expect(lockState("SOL", { ...ok, mvp: true, network: null, chain: null }).kind).toBe("closed");
    expect(lockState("SOL", { ...live, chain: null })).toEqual({ kind: "loading" });
    expect(lockState("BTC", { ...live, chain: chain(null) })).toEqual({
      kind: "closed",
      text: "Not tradable yet",
      sub: "no BTC market on devnet",
    });
    const closed = (m: Market, flags = 0) =>
      lockState("SOL", { ...live, chain: chain(m, fresh, flags) }).kind;
    expect(closed(market({ status: "Frozen" }))).toBe("closed");
    expect(closed(market({ flags: MARKET_FLAG.insolvent }))).toBe("closed");
    expect(closed(market({ flags: MARKET_FLAG.syncPaused }))).toBe("closed");
    expect(closed(market({ flags: MARKET_FLAG.opensPaused }))).toBe("closed");
    expect(closed(market(), CONFIG_FLAG.opensPaused)).toBe("closed");
  });

  it("is closed while the network is not answering, and when the program is not set up", () => {
    expect(lockState("SOL", { ...live, chain: chain(market()), stale: true })).toEqual({
      kind: "closed",
      text: "Not tradable now",
      sub: "the network is not answering; these figures may be old",
    });
    expect(lockState("SOL", { ...live, chain: null, error: "HTTP 429" })).toEqual({
      kind: "closed",
      text: "Not tradable now",
      sub: "the network is not answering",
    });
    // No Config account: closed with a reason, not "Reading the network…" forever.
    expect(
      lockState("SOL", { ...live, chain: { now: fresh, config: null, market: market() } }),
    ).toEqual({
      kind: "closed",
      text: "Not tradable yet",
      sub: "PerpFunding is not set up on devnet",
    });
  });

  it("is closed below the pool's opening minimum: 100 of 100,000 USDC, as on 11 Dec", () => {
    const s = lockState("SOL", {
      ...live,
      chain: chain(market()),
      pool: { nav: 100n * USDC, maxLong: 0n, maxShort: 0n },
    });
    expect(s).toEqual({
      kind: "closed",
      text: "Pool below its opening minimum (100 of 100,000 USDC)",
    });
    // Rounded down: 99,999.9 is not shown as 100,000.
    expect(
      lockState("SOL", {
        ...live,
        chain: chain(market()),
        pool: { nav: MIN_NAV - 100_000n, maxLong: null, maxShort: null },
      }),
    ).toMatchObject({ text: "Pool below its opening minimum (99,999 of 100,000 USDC)" });
  });

  it("says when the pool is empty, and when no size passes on either side", () => {
    expect(
      lockState("SOL", {
        ...live,
        chain: chain(market()),
        pool: { nav: 0n, maxLong: 0n, maxShort: 0n },
      }),
    ).toEqual({
      kind: "closed",
      text: "No pool liquidity yet",
      sub: "opens need 100,000 USDC in the pool",
    });
    expect(
      lockState("SOL", {
        ...live,
        chain: chain(market()),
        pool: { ...healthy, maxLong: 0n, maxShort: 0n },
      }),
    ).toMatchObject({ kind: "closed", text: "No room to open now" });
    // One side with room is enough: the ticket lets the user choose.
    expect(
      lockState("SOL", { ...live, chain: chain(market()), pool: { ...healthy, maxShort: 0n } })
        .kind,
    ).toBe("open");
    // Sizes not computed (a print pending): the NAV alone decides; the ticket holds the open.
    expect(
      lockState("SOL", {
        ...live,
        chain: chain(market(), G + 3600n * 31n + 60n),
        pool: { ...healthy, maxLong: null, maxShort: null },
      }).kind,
    ).toBe("open");
  });

  it("waits for the program's maths, and says so if it fails", () => {
    expect(
      lockState("SOL", { ...live, chain: chain(market()), math: "loading", pool: null }),
    ).toEqual({ kind: "loading" });
    expect(
      lockState("SOL", { ...live, chain: chain(market()), math: "error", pool: null }),
    ).toMatchObject({ kind: "closed", text: "Not tradable now" });
  });

  it("says warm-up is complete once every warm-up print is in, and names a short pool", () => {
    expect(
      lockState("SOL", {
        ...live,
        chain: chain(market({ status: "Warmup", lastK: 24 }), G + 3600n * 24n + 120n),
      }),
    ).toEqual({
      kind: "closed",
      text: "Warm-up complete, going live shortly",
      sub: "all 24 warm-up prints in",
    });
    expect(
      lockState("SOL", {
        ...live,
        chain: chain(market({ status: "Warmup", lastK: 5 }), G + 3600n * 5n + 60n),
        pool: { nav: 100n * USDC, maxLong: null, maxShort: null },
      }),
    ).toEqual({
      kind: "closed",
      text: "Opens for trading about 15:00 UTC, 12 Dec",
      sub: "warm-up: 5 of 24 prints · pool 100 of 100,000 USDC needed",
    });
  });
});
