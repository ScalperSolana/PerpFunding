import { readFileSync } from "node:fs";
import { pct, signedPct } from "@funding/feed-client";
import type { MarketFunding, MarketFundingOk } from "@funding/feed-client";
import { describe, expect, it, vi } from "vitest";
import { MARKETS } from "@/config/markets";
import {
  BINANCE_FUNDING_INFO,
  CG_ERROR_RETRY_S,
  CG_REFRESH_S,
  INTERVAL_REFRESH_S,
  createVenuesSource,
  pageShortfall,
} from "@/lib/venues/source";
import {
  DEFAULT_INTERVAL_MIN,
  INTERVAL_MAX_AGE_S,
  KNOWN_INTERVALS,
  VENUES,
  VENUE_MARKETS,
  COINGECKO_DEMO_API,
  COINGECKO_DEMO_KEY_HEADER,
  PRO_API,
  buildMarket,
  cgPercentToWad,
  coingeckoApi,
  derivativesUrl,
  parseBinanceFundingInfo,
  parseBybitInstrument,
  parseDerivatives,
  parseOkxFundingRate,
  parseSimplePrice,
  perHourWad,
  resolveInterval,
  simplePriceUrl,
  snapshotTime,
  type IntervalTable,
  type RawRow,
  type VenueMarketTable,
  type VenueRow,
} from "@/lib/venues/model";
import { diverges } from "@/lib/venues/view";

// Real responses recorded on 2026-12-11 at about 19:45 UTC, one request each (the URL and time are
// in each file): CoinGecko /derivatives and /simple/price, Binance fundingInfo (trimmed to six
// symbols), Bybit instruments-info and OKX funding-rate for the four whitelisted tickers.
const dir = new URL("./fixtures/venues/", import.meta.url);
const fixture = (name: string): unknown =>
  (JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { body: unknown }).body;

const derivBody = fixture("cg-derivatives.json") as RawRow[];
const priceBody = fixture("cg-simple-price.json");
const SNAPSHOT = 1797018049; // newest last_traded_at among the whitelisted rows (Bybit)
const NOW = 1797018400;

const binance = parseBinanceFundingInfo(fixture("binance-fundingInfo.json"));
const intervalsAt = (readAt: number): IntervalTable => ({
  binance: { readAt, bySymbol: binance },
  bybit: new Map(
    VENUE_MARKETS.map((m) => {
      const s = m.tickers.bybit;
      const minutes = parseBybitInstrument(fixture(`bybit-instruments-${s}.json`), s);
      return [s, { minutes, readAt }];
    }),
  ),
  okx: new Map(
    VENUE_MARKETS.map((m) => {
      const s = m.tickers.okx;
      const minutes = parseOkxFundingRate(fixture(`okx-funding-rate-${s}.json`), s);
      return [s, { minutes, readAt }];
    }),
  ),
});
const INTERVALS = intervalsAt(NOW - 60);
const NO_INTERVALS: IntervalTable = { bybit: new Map(), okx: new Map() };

/** A Phoenix market as `marketFunding` returns it, with one applied print. */
function phoenixAt(symbol: string, printPct: string, wad: string): MarketFundingOk {
  const last = { ts: 1797015605, boundary: 1797015600, pct: printPct, wad, late: false };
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
// 0.00122 %/h = 1.22e-5 of notional = 12,200,000,000,000 WAD.
const PHOENIX_SOL = phoenixAt("SOL", "0.00122", "12200000000000");
const phoenixFor = (symbol: string): MarketFunding =>
  symbol === "SOL" ? PHOENIX_SOL : phoenixAt(symbol, "0.00125", "12500000000000");

const cgInput = (rows: RawRow[] = derivBody) => ({
  rows: parseDerivatives(rows),
  prices: parseSimplePrice(priceBody),
});
const market = (symbol: string) => VENUE_MARKETS.find((m) => m.symbol === symbol)!;
const build = (symbol: string, rows?: RawRow[], intervals = INTERVALS) =>
  buildMarket(market(symbol), cgInput(rows), intervals, phoenixFor(symbol), NOW);
const row = (t: VenueMarketTable, venue: string): VenueRow =>
  t.venues.find((v) => v.venue === venue)!;
const quoted = (r: VenueRow) => {
  if (r.status !== "quoted") throw new Error(`${r.venue} ${r.ticker}: ${r.status}`);
  return r;
};
/** WAD (1e18 = 100 %) as percent with `dp` decimals. */
const asPct = (wad: string, dp: number) => pct(BigInt(wad), dp);

describe("whitelist", () => {
  it("covers exactly the app's markets and the six venues of 06 §6.5", () => {
    expect(VENUE_MARKETS.map((m) => m.symbol)).toEqual(MARKETS.map((m) => m.symbol));
    expect(VENUES.map((v) => v.cgExchangeId)).toEqual([
      "binance_futures",
      "bybit",
      "okex_swap",
      "hyperliquid",
      "pacifica",
      "backpack-futures",
    ]);
    expect(market("HYPE").tickers).toEqual({
      binance: "HYPEUSDT",
      bybit: "HYPEUSDT",
      okx: "HYPE-USDT-SWAP",
      hyperliquid: "HYPE-USD",
      pacifica: "HYPE-PERP_USDC",
      backpack: "HYPE_USDC_PERP",
    });
  });

  it("asks CoinGecko with one filtered /derivatives call, never the 3 dp exchange tickers", () => {
    const u = new URL(derivativesUrl());
    expect(u.origin + u.pathname).toBe("https://pro-api.coingecko.com/api/v3/derivatives");
    expect(u.searchParams.get("coin_ids")).toBe("solana,bitcoin,ethereum,hyperliquid");
    expect(u.searchParams.get("exchange_ids")).toBe(
      "binance_futures,bybit,okex_swap,hyperliquid,pacifica,backpack-futures,phoenix",
    );
    expect(u.searchParams.get("contract_type")).toBe("perpetual");
    expect(u.searchParams.get("per_page")).toBe("250");
    expect(new URL(simplePriceUrl()).searchParams.get("ids")).toBe(
      "solana,bitcoin,ethereum,hyperliquid",
    );
  });

  it("finds every whitelisted ticker in the recorded answer, and only those", () => {
    for (const m of VENUE_MARKETS) {
      const t = build(m.symbol);
      expect(t.venues.map((v) => v.status)).toEqual(VENUES.map(() => "quoted"));
    }
    // Binance lists SOLUSDC and SOLUSD_PERP too; only SOLUSDT is compared.
    expect(quoted(row(build("SOL"), "binance")).ticker).toBe("SOLUSDT");
  });

  it("never takes Phoenix from CoinGecko's Phoenix row", () => {
    const cgPhoenixSol = derivBody.find((r) => r.exchange_id === "phoenix" && r.symbol === "SOL")!;
    expect(cgPhoenixSol.funding_rate).toBe(0.0012435601350151006);
    const t = build("SOL");
    expect(t.phoenix).toMatchObject({ ok: true, pct: "0.00122", perHourWad: "12200000000000" });
    expect(t.venues.some((v) => (v.venue as string) === "phoenix")).toBe(false);
    expect(JSON.stringify(t)).not.toContain("0.00124356");
    // With CoinGecko's Phoenix rows removed, nothing changes but its OI and basis.
    const without = derivBody.filter((r) => r.exchange_id !== "phoenix");
    expect(build("SOL", without)).toEqual({ ...t, phoenixMarket: null });
  });

  it("takes only Phoenix's open interest and basis from CoinGecko's Phoenix row", () => {
    expect(build("SOL").phoenixMarket).toEqual({
      ticker: "SOL",
      oiUsd: "4528522.06",
      basisPct: "-0.017765",
      asOf: 1797018044,
    });
    // A Phoenix row for the wrong coin is not used.
    const odd = derivBody.map((r) =>
      r.exchange_id === "phoenix" && r.symbol === "SOL" ? { ...r, coin_id: "bitcoin" } : r,
    );
    expect(build("SOL", odd).phoenixMarket).toBeNull();
  });
});

describe("intervals", () => {
  it("reads Binance per symbol: SOL, BTC, ETH 8 h; HYPEUSDT 4 h", () => {
    expect(binance.get("SOLUSDT")).toBe(480);
    expect(binance.get("BTCUSDT")).toBe(480);
    expect(binance.get("ETHUSDT")).toBe(480);
    expect(binance.get("HYPEUSDT")).toBe(240);
  });

  it("leaves out one odd Binance entry without dropping the others", () => {
    const body = fixture("binance-fundingInfo.json") as object[];
    const odd = [...body, { symbol: "ODDUSDT", fundingIntervalHours: 0.5 }, { symbol: "NOINT" }];
    const m = parseBinanceFundingInfo(odd);
    expect(m.get("HYPEUSDT")).toBe(240);
    expect(m.has("ODDUSDT")).toBe(false);
    expect(m.has("NOINT")).toBe(false);
    expect(() => parseBinanceFundingInfo({ code: -1 })).toThrow(/invalid body/);
  });

  it("reads Bybit's fundingInterval minutes and derives OKX from its funding times", () => {
    for (const m of VENUE_MARKETS) {
      expect(INTERVALS.bybit.get(m.tickers.bybit)?.minutes).toBe(480);
      expect(INTERVALS.okx.get(m.tickers.okx)?.minutes).toBe(480);
    }
    expect(() => parseBybitInstrument({ retCode: 10001, result: { list: [] } }, "X")).toThrow();
    expect(() =>
      parseOkxFundingRate(
        { code: "0", data: [{ instId: "A", fundingTime: "100", nextFundingTime: "100" }] },
        "A",
      ),
    ).toThrow(/odd interval/);
  });

  it("takes OKX's interval from the period in progress, prevFundingTime to fundingTime", () => {
    const H = 3_600_000;
    const at = (prev: number | undefined) => ({
      code: "0",
      data: [
        {
          instId: "A",
          fundingTime: String(100 * H),
          nextFundingTime: String(101 * H), // the next period is 1 h: a change announced by OKX
          ...(prev !== undefined ? { prevFundingTime: String(prev) } : {}),
        },
      ],
    });
    expect(parseOkxFundingRate(at(92 * H), "A")).toBe(480);
    // Without prevFundingTime: the next period's length.
    expect(parseOkxFundingRate(at(undefined), "A")).toBe(60);
    expect(() => parseOkxFundingRate(at(100 * H), "A")).toThrow(/odd interval/);
  });

  it("uses 1 h for Hyperliquid, Pacifica and Backpack", () => {
    for (const id of ["hyperliquid", "pacifica", "backpack"]) {
      const v = VENUES.find((x) => x.id === id)!;
      expect(resolveInterval(v, "X", NO_INTERVALS, NOW)).toMatchObject({
        minutes: 60,
        verified: true,
      });
    }
  });

  it("uses the table checked 11 Dec when Binance or Bybit was not read: HYPE Binance is 4 h", () => {
    const bn = VENUES.find((v) => v.id === "binance")!;
    const by = VENUES.find((v) => v.id === "bybit")!;
    // The table holds exactly the recorded answers of 2026-12-11.
    for (const m of VENUE_MARKETS) {
      expect(KNOWN_INTERVALS.binance[m.tickers.binance]).toBe(binance.get(m.tickers.binance));
      expect(KNOWN_INTERVALS.bybit[m.tickers.bybit]).toBe(
        INTERVALS.bybit.get(m.tickers.bybit)?.minutes,
      );
    }
    expect(resolveInterval(bn, "HYPEUSDT", NO_INTERVALS, NOW)).toEqual({
      minutes: 240,
      origin: "table",
      verified: true,
      checked: "11 Dec 2026",
      note: "4 h, from Binance's published schedule checked 11 Dec 2026 (Binance fundingInfo not read)",
    });
    expect(resolveInterval(bn, "SOLUSDT", NO_INTERVALS, NOW)).toMatchObject({
      minutes: 480,
      origin: "table",
    });
    expect(resolveInterval(by, "HYPEUSDT", NO_INTERVALS, NOW)).toMatchObject({
      minutes: 480,
      origin: "table",
    });
    // A live read wins over the table.
    expect(resolveInterval(bn, "HYPEUSDT", INTERVALS, NOW)).toMatchObject({
      minutes: 240,
      origin: "live",
      verified: true,
    });
  });

  it("assumes 8 h, unverified, only with no live read and no table entry", () => {
    const bn = VENUES.find((v) => v.id === "binance")!;
    const okx = VENUES.find((v) => v.id === "okx")!;
    const missing = resolveInterval(bn, "ZZZUSDT", INTERVALS, NOW);
    expect(missing).toMatchObject({
      minutes: DEFAULT_INTERVAL_MIN,
      origin: "assumed",
      verified: false,
    });
    expect(missing.note).toBe(
      "8 h assumed, unverified (no valid ZZZUSDT entry in Binance fundingInfo)",
    );
    expect(
      resolveInterval(bn, "SOLUSDT", NO_INTERVALS, NOW, { binance: {}, bybit: {} }),
    ).toMatchObject({ origin: "assumed", verified: false });
    // OKX has no table entry: it answers from the deploy host.
    expect(resolveInterval(okx, "SOL-USDT-SWAP", NO_INTERVALS, NOW)).toEqual({
      minutes: 480,
      origin: "assumed",
      verified: false,
      note: "8 h assumed, unverified (OKX not reachable)",
    });
  });

  it("gives an assumed interval no gap, so no badge, widest gap or default market", () => {
    const t = buildMarket(market("HYPE"), cgInput(), NO_INTERVALS, phoenixFor("HYPE"), NOW);
    expect(quoted(row(t, "okx")).interval.origin).toBe("assumed");
    expect(quoted(row(t, "okx")).gapPerHourWad).toBeNull();
    expect(quoted(row(t, "okx")).gapAnnualWad).toBeNull();
    expect(quoted(row(t, "binance")).gapPerHourWad).not.toBeNull();
  });

  it("keeps a read older than 6 h and says so", () => {
    const bn = VENUES.find((v) => v.id === "binance")!;
    const old = intervalsAt(NOW - INTERVAL_MAX_AGE_S - 1);
    expect(resolveInterval(bn, "HYPEUSDT", old, NOW)).toMatchObject({
      minutes: 240,
      origin: "live",
      verified: true,
      note: "4 h, from Binance fundingInfo, last read over 6 h ago",
    });
    expect(resolveInterval(bn, "HYPEUSDT", intervalsAt(NOW - INTERVAL_MAX_AGE_S), NOW).note).toBe(
      "4 h, from Binance fundingInfo",
    );
  });
});

describe("normalisation to a fraction of notional per hour", () => {
  it("divides by the interval: 8 h, 4 h and 1 h from the recorded answer", () => {
    // Binance BTCUSDT 0.001747 % per 8 h → 0.000218375 %/h.
    const btc = quoted(row(build("BTC"), "binance"));
    expect(btc.nativePct).toBe("0.001747");
    expect(btc.interval).toMatchObject({ minutes: 480, verified: true });
    expect(btc.perHourWad).toBe("2183750000000");
    // Binance HYPEUSDT 0.005 % per 4 h → 0.00125 %/h.
    const hype = quoted(row(build("HYPE"), "binance"));
    expect(hype.interval.minutes).toBe(240);
    expect(hype.perHourWad).toBe("12500000000000");
    // Hyperliquid ETH-USD 0.00082833 % per 1 h, unchanged.
    const eth = quoted(row(build("ETH"), "hyperliquid"));
    expect(eth.perHourWad).toBe("8283300000000");
    expect(eth.annualWad).toBe((8283300000000n * 8760n).toString());
  });

  it("reproduces research/venues-funding.md §2.4's worked example", () => {
    const vec = [
      { pct: 0.00122, minutes: 60, hour: "0.001220", annual: "10.69" }, // Phoenix print
      { pct: 0.00038902, minutes: 60, hour: "0.000389", annual: "3.41" }, // Hyperliquid
      { pct: 0.002191, minutes: 480, hour: "0.000274", annual: "2.40" }, // Binance
      { pct: 0.0015047, minutes: 480, hour: "0.000188", annual: "1.65" }, // OKX
    ];
    for (const v of vec) {
      const h = perHourWad(cgPercentToWad(v.pct), v.minutes);
      expect(pct(h, 6)).toBe(v.hour);
      expect(pct(h * 8760n, 2)).toBe(v.annual);
    }
    // Phoenix minus Hyperliquid: 0.000831 %/h, about 7.3 % a year.
    const gap = cgPercentToWad(0.00122) - cgPercentToWad(0.00038902);
    expect(pct(gap, 6)).toBe("0.000831");
    expect(pct(gap * 8760n, 1)).toBe("7.3");
  });

  it("converts CoinGecko's float64 exactly to 16 decimals, exponent form included", () => {
    expect(cgPercentToWad(-1.7411501421400582e-5)).toBe(-174115014214n);
    expect(cgPercentToWad(0.0038729999999999997)).toBe(38730000000000n);
    expect(cgPercentToWad(0)).toBe(0n);
    expect(() => cgPercentToWad(Number.NaN)).toThrow();
    expect(() => cgPercentToWad(100)).toThrow();
  });

  it("truncates toward zero and keeps the sign", () => {
    expect(perHourWad(-17n, 480)).toBe(-2n);
    expect(perHourWad(17n, 480)).toBe(2n);
    expect(() => perHourWad(1n, 0)).toThrow();
  });

  it("gives the gap as Phoenix's print minus the venue, per hour and simple annual", () => {
    const hl = quoted(row(build("SOL"), "hyperliquid")); // 0.00125 %/h settled
    expect(hl.gapPerHourWad).toBe((12200000000000n - 12500000000000n).toString());
    expect(hl.gapAnnualWad).toBe((-300000000000n * 8760n).toString());
    expect(asPct(hl.gapPerHourWad!, 5)).toBe("-0.00003");
  });
});

describe("tagging and the other columns", () => {
  it("tags Hyperliquid settled and every other venue in progress", () => {
    const t = build("SOL");
    const kinds = Object.fromEntries(t.venues.map((v) => [v.venue, quoted(v).rateKind]));
    expect(kinds).toEqual({
      binance: "in_progress",
      bybit: "in_progress",
      okx: "in_progress",
      hyperliquid: "settled",
      pacifica: "in_progress",
      backpack: "in_progress",
    });
  });

  it("carries OI (CoinGecko, USD), basis as sent, the snapshot time and spot", () => {
    const t = build("BTC");
    const bn = quoted(row(t, "binance"));
    expect(bn.oiUsd).toBe("5042720565");
    expect(bn.oiSides).toBe("one");
    expect(bn.basisPct).toBe("0.037143");
    expect(bn.price).toBe("46661.46");
    expect(bn.asOf).toBe(1797018048);
    expect(quoted(row(t, "okx")).oiSides).toBe("unchecked");
    // CoinGecko's Hyperliquid OI is half of Hyperliquid's own figure (research/venues-funding.md §1.2), not "one side".
    expect(quoted(row(t, "hyperliquid")).oiSides).toBe("half_native");
    expect(quoted(row(t, "bybit")).oiSides).toBe("one");
    expect(quoted(row(t, "okx")).basisPct).toBe("-0.050956");
    expect(t.spot).toEqual({ usd: "46669.37587754", change24hPct: "-1.5568", at: 1797018316 });
    expect(snapshotTime(derivBody)).toBe(SNAPSHOT);
  });
});

describe("missing and malformed venues", () => {
  it("shows a venue CoinGecko did not return as not quoted in the last 24 h", () => {
    const rows = derivBody.filter(
      (r) => !(r.exchange_id === "pacifica" && r.symbol === "SOL-PERP_USDC"),
    );
    const t = build("SOL", rows);
    expect(row(t, "pacifica")).toEqual({
      venue: "pacifica",
      name: "Pacifica",
      ticker: "SOL-PERP_USDC",
      status: "not_quoted",
    });
    expect(row(t, "binance").status).toBe("quoted");
  });

  it("marks a malformed whitelisted row invalid, and ignores a malformed unrelated row", () => {
    const rows = derivBody.map((r) =>
      r.exchange_id === "bybit" && r.symbol === "SOLUSDT" ? { ...r, funding_rate: "0.01" } : r,
    );
    rows.push({
      exchange_id: "bybit",
      symbol: "JUNK",
      contract_type: "perpetual",
      funding_rate: "x",
    });
    const t = build("SOL", rows);
    expect(row(t, "bybit").status).toBe("invalid");
    expect(row(t, "binance").status).toBe("quoted");
    expect(build("BTC", rows).venues.every((v) => v.status === "quoted")).toBe(true);
  });

  it("marks a row with an out-of-range basis or open interest invalid, not every market", () => {
    const odd = (f: (r: RawRow) => RawRow) =>
      derivBody.map((r) =>
        r.exchange_id === "binance_futures" && r.symbol === "SOLUSDT" ? f(r) : r,
      );
    for (const rows of [
      odd((r) => ({ ...r, basis: 1e15 })),
      odd((r) => ({ ...r, open_interest: 2e15 })),
      odd((r) => ({ ...r, open_interest: -1 })),
    ]) {
      const t = build("SOL", rows);
      expect(row(t, "binance").status).toBe("invalid");
      expect(row(t, "bybit").status).toBe("quoted");
      expect(t.phoenix.ok).toBe(true);
      expect(build("BTC", rows).venues.every((v) => v.status === "quoted")).toBe(true);
    }
    // Phoenix's own CoinGecko row out of range: no OI or basis, the rest unchanged.
    const ph = derivBody.map((r) =>
      r.exchange_id === "phoenix" && r.symbol === "SOL" ? { ...r, basis: -1e15 } : r,
    );
    const t = build("SOL", ph);
    expect(t.phoenixMarket).toBeNull();
    expect(t.phoenix.ok).toBe(true);
  });

  it("leaves one coin's spot empty when its price cannot be shown", () => {
    const prices = parseSimplePrice(priceBody) as Record<string, { usd: number }>;
    const t = buildMarket(
      market("SOL"),
      {
        rows: parseDerivatives(derivBody),
        prices: { ...prices, solana: { ...prices.solana!, usd: 1e16 } } as never,
      },
      INTERVALS,
      phoenixFor("SOL"),
      NOW,
    );
    expect(t.spot).toBeNull();
    expect(row(t, "binance").status).toBe("quoted");
  });

  it("ignores an unrelated ticker whose symbol or exchange is null", () => {
    const rows = [
      ...derivBody,
      { exchange_id: "bybit", symbol: null, contract_type: "perpetual" },
      { exchange_id: null, symbol: null, contract_type: null },
    ] as unknown as RawRow[];
    expect(parseDerivatives(rows)).toHaveLength(derivBody.length + 2);
    expect(build("SOL", rows).venues.every((v) => v.status === "quoted")).toBe(true);
  });

  it("rejects a body that is not a list of tickers", () => {
    expect(() => parseDerivatives({ error: "x" })).toThrow(/invalid body/);
  });

  it("keeps the venues but leaves gaps empty when Phoenix could not be read", () => {
    const t = buildMarket(
      market("SOL"),
      cgInput(),
      INTERVALS,
      {
        symbol: "SOL",
        ok: false,
        error: "HTTP 503",
        fetchedAt: NOW,
      },
      NOW,
    );
    expect(t.phoenix).toEqual({ ok: false, source: "phoenix-external", error: "HTTP 503" });
    expect(quoted(row(t, "binance")).gapPerHourWad).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// The server cache, with recorded bodies behind a fake fetch and a fake clock.

const KEY = "test-key-not-real";

interface HarnessOptions {
  /** Binance and Bybit refuse this server, as they do a US-hosted one (HTTP 451 and 403). */
  blockCex?: boolean;
  phoenix?: (symbol: string) => MarketFunding;
  /** The `/derivatives` body to serve. */
  derivatives?: unknown;
}

function harness(o: HarnessOptions = {}) {
  let now = NOW;
  let cgDown = false;
  const calls: string[] = [];
  const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    const u = new URL(url);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (u.host === "pro-api.coingecko.com") {
      expect(new Headers(init?.headers).get("x-cg-pro-api-key")).toBe(KEY);
      if (cgDown) return new Response("{}", { status: 503 });
      return json(u.pathname.endsWith("/derivatives") ? (o.derivatives ?? derivBody) : priceBody);
    }
    if (o.blockCex && url === BINANCE_FUNDING_INFO) return new Response("{}", { status: 451 });
    if (o.blockCex && u.host === "api.bybit.com") return new Response("{}", { status: 403 });
    if (url === BINANCE_FUNDING_INFO) return json(fixture("binance-fundingInfo.json"));
    if (u.host === "api.bybit.com") {
      return json(fixture(`bybit-instruments-${u.searchParams.get("symbol")}.json`));
    }
    if (u.host === "www.okx.com") throw new TypeError("fetch failed");
    if (u.host === "my.okx.com") {
      return json(fixture(`okx-funding-rate-${u.searchParams.get("instId")}.json`));
    }
    throw new Error(`unexpected ${url}`);
  });
  let key: string | undefined = KEY;
  const source = createVenuesSource({
    fetch: fetchFn as unknown as typeof fetch,
    now: () => now,
    apiKey: () => key,
    phoenix: async (s) => (o.phoenix ?? phoenixFor)(s),
  });
  return {
    source,
    calls,
    cgCalls: () => calls.filter((c) => c.includes("coingecko")).length,
    advance: (s: number) => (now += s),
    setCgDown: (v: boolean) => (cgDown = v),
    setKey: (k: string | undefined) => (key = k),
  };
}

describe("venues cache", () => {
  it("loads once per 5 minutes and shares one load between concurrent callers", async () => {
    const h = harness();
    const [a, b] = await Promise.all([h.source.snapshot(), h.source.snapshot()]);
    expect(a).toEqual(b);
    expect(h.cgCalls()).toBe(2); // one /derivatives, one /simple/price
    expect(a.attribution).toBe("Data by CoinGecko API");
    expect(a.coingecko).toEqual({ ok: true, snapshotAt: SNAPSHOT, fetchedAt: NOW });
    // Intervals: Binance 1, Bybit 4, OKX 4 × (www fails, my answers) = 13.
    expect(h.calls.length - h.cgCalls()).toBe(13);
    const sol = a.markets.find((m) => m.symbol === "SOL")!;
    expect(quoted(row(sol, "okx")).interval).toMatchObject({ minutes: 480, verified: true });

    h.advance(CG_REFRESH_S - 1);
    await h.source.snapshot();
    expect(h.cgCalls()).toBe(2);
    h.advance(1);
    await h.source.snapshot();
    expect(h.cgCalls()).toBe(4);
    expect(h.calls.length - h.cgCalls()).toBe(13); // intervals not due again for hours
  });

  it("refreshes intervals within 6 h and asks the OKX host that last answered first", async () => {
    const h = harness();
    await h.source.snapshot();
    const before = h.calls.length;
    h.advance(INTERVAL_REFRESH_S);
    await h.source.snapshot();
    const again = h.calls.slice(before).filter((c) => !c.includes("coingecko"));
    // Binance 1, Bybit 4, OKX 4: my.okx.com answered last time, so www.okx.com is not tried.
    expect(again.length).toBe(9);
    expect(again.some((c) => c.includes("www.okx.com"))).toBe(false);
  });

  it("serves the last good snapshot with staleReason when CoinGecko fails", async () => {
    const h = harness();
    const good = await h.source.snapshot();
    h.advance(CG_REFRESH_S);
    h.setCgDown(true);
    const stale = await h.source.snapshot();
    expect(stale.coingecko).toEqual({
      ok: true,
      snapshotAt: SNAPSHOT,
      fetchedAt: NOW,
      staleReason: "pro-api.coingecko.com/api/v3/derivatives: HTTP 503",
      spotStaleReason: "pro-api.coingecko.com/api/v3/simple/price: HTTP 503",
    });
    expect(stale.markets).toEqual(good.markets.map((m) => ({ ...m })));
    expect(JSON.stringify(stale)).not.toContain(KEY);
    // Retries no sooner than 60 s after a failure.
    const n = h.cgCalls();
    h.advance(CG_ERROR_RETRY_S - 1);
    await h.source.snapshot();
    expect(h.cgCalls()).toBe(n);
    h.setCgDown(false);
    h.advance(1);
    const back = await h.source.snapshot();
    expect(h.cgCalls()).toBe(n + 2);
    expect(back.coingecko).toEqual({
      ok: true,
      snapshotAt: SNAPSHOT,
      fetchedAt: NOW + CG_REFRESH_S + CG_ERROR_RETRY_S,
    });
  });

  it("reports an error and no venue figures when CoinGecko was never read", async () => {
    const h = harness();
    h.setCgDown(true);
    const s = await h.source.snapshot();
    expect(s.coingecko).toEqual({
      ok: false,
      error: "pro-api.coingecko.com/api/v3/derivatives: HTTP 503",
    });
    for (const m of s.markets) {
      expect(m.venues.every((v) => v.status === "no_data")).toBe(true);
      expect(m.phoenix.ok).toBe(true);
    }
  });

  it("uses the 11 Dec table when Binance (451) and Bybit (403) refuse: HYPE Binance is 4 h", async () => {
    // The review's case: Phoenix HYPE at 0.000170 %/h, Binance HYPEUSDT 0.005 % per 4 h.
    const hype = phoenixAt("HYPE", "0.00017", "1700000000000");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = harness({ blockCex: true, phoenix: (s) => (s === "HYPE" ? hype : phoenixFor(s)) });
    const s = await h.source.snapshot();
    warn.mockRestore();
    const t = s.markets.find((m) => m.symbol === "HYPE")!;
    const bn = quoted(row(t, "binance"));
    expect(bn.interval).toMatchObject({ minutes: 240, origin: "table", verified: true });
    expect(asPct(bn.perHourWad, 6)).toBe("0.001250");
    expect(signedPct(BigInt(bn.gapPerHourWad!), 6)).toBe("−0.001080");
    expect(diverges(BigInt(bn.gapPerHourWad!))).toBe(true);
    expect(quoted(row(t, "bybit")).interval).toMatchObject({ minutes: 480, origin: "table" });
    // OKX still read live.
    expect(quoted(row(t, "okx")).interval.origin).toBe("live");
  });

  it("answers with every market when one CoinGecko row is out of range (was HTTP 500)", async () => {
    const rows = derivBody.map((r) =>
      r.exchange_id === "hyperliquid" && r.symbol === "BTC-USD" ? { ...r, basis: 1e15 } : r,
    );
    const h = harness({ derivatives: rows });
    const s = await h.source.snapshot();
    expect(s.coingecko).toEqual({ ok: true, snapshotAt: SNAPSHOT, fetchedAt: NOW });
    const btc = s.markets.find((m) => m.symbol === "BTC")!;
    expect(row(btc, "hyperliquid").status).toBe("invalid");
    expect(row(btc, "binance").status).toBe("quoted");
    expect(s.markets.every((m) => m.phoenix.ok)).toBe(true);
  });

  it("reads CoinGecko's total header and says when rows were left on a later page", () => {
    expect(pageShortfall("52", 250)).toBeUndefined();
    expect(pageShortfall(null, 250)).toBeUndefined();
    expect(pageShortfall("x", 250)).toBeUndefined();
    expect(pageShortfall("251", 250)).toBe(
      "CoinGecko listed 251 rows; only the first 250 were read",
    );
  });

  it("makes no request without COINGECKO_API_KEY", async () => {
    const h = harness();
    h.setKey(undefined);
    const s = await h.source.snapshot();
    expect(h.calls).toEqual([]);
    expect(s.coingecko).toEqual({ ok: false, error: "COINGECKO_API_KEY is not set" });
  });
});

describe("CoinGecko host and key header (COINGECKO_BASE_URL, COINGECKO_KEY_HEADER)", () => {
  it("defaults to the Pro API and its header", () => {
    expect(coingeckoApi({})).toEqual({
      base: "https://pro-api.coingecko.com/api/v3",
      keyHeader: "x-cg-pro-api-key",
    });
    expect(coingeckoApi({ COINGECKO_BASE_URL: " ", COINGECKO_KEY_HEADER: "" })).toEqual(PRO_API);
  });

  it("takes a Demo key's host and header from the environment", () => {
    expect(
      coingeckoApi({
        COINGECKO_BASE_URL: "https://api.coingecko.com/api/v3/",
        COINGECKO_KEY_HEADER: "X-CG-DEMO-API-KEY",
      }),
    ).toEqual({ base: COINGECKO_DEMO_API, keyHeader: COINGECKO_DEMO_KEY_HEADER });
    expect(new URL(derivativesUrl(COINGECKO_DEMO_API)).host).toBe("api.coingecko.com");
  });

  it("refuses a header or URL that could send the key somewhere else", () => {
    expect(() => coingeckoApi({ COINGECKO_KEY_HEADER: "authorization" })).toThrow(
      /COINGECKO_KEY_HEADER must be one of/,
    );
    expect(() => coingeckoApi({ COINGECKO_BASE_URL: "http://api.coingecko.com/api/v3" })).toThrow(
      /plain https URL/,
    );
    expect(() =>
      coingeckoApi({ COINGECKO_BASE_URL: "https://api.coingecko.com/api/v3?x=1" }),
    ).toThrow(/plain https URL/);
    expect(() => coingeckoApi({ COINGECKO_BASE_URL: "not a url" })).toThrow(/not a URL/);
  });

  it("sends both calls to the configured host, with the key in the configured header only", async () => {
    const seen: { path: string; demo: string | null; pro: string | null }[] = [];
    const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(input));
      if (u.host === "api.coingecko.com") {
        const h = new Headers(init?.headers);
        seen.push({
          path: u.pathname,
          demo: h.get("x-cg-demo-api-key"),
          pro: h.get("x-cg-pro-api-key"),
        });
        const body = u.pathname.endsWith("/derivatives") ? derivBody : priceBody;
        return new Response(JSON.stringify(body), { status: 200 });
      }
      if (u.host === "pro-api.coingecko.com") throw new Error("the Pro host must not be called");
      return new Response("{}", { status: 503 }); // the venues' interval reads: not under test
    });
    const source = createVenuesSource({
      fetch: fetchFn as unknown as typeof fetch,
      now: () => NOW,
      apiKey: () => KEY,
      api: coingeckoApi({
        COINGECKO_BASE_URL: COINGECKO_DEMO_API,
        COINGECKO_KEY_HEADER: COINGECKO_DEMO_KEY_HEADER,
      }),
      phoenix: async (s) => phoenixFor(s),
    });
    const s = await source.snapshot();
    expect(s.coingecko).toMatchObject({ ok: true, snapshotAt: SNAPSHOT });
    expect(seen.map((x) => x.path).sort()).toEqual(["/api/v3/derivatives", "/api/v3/simple/price"]);
    expect(seen.every((x) => x.demo === KEY && x.pro === null)).toBe(true);
  });
});
