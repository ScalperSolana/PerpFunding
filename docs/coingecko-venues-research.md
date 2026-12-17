# Other venues' funding: CoinGecko and the venues' own APIs

Evidence for PerpFunding's "Funding across venues" view (`/app/venues`), also used by Spread and Arbitrage. Published from our private specification (section numbers such as 06 §6.5 refer to it). Read on 2026-12-11; times are UTC. Every fact was checked by a real request to the named API on that day, unless marked otherwise. The CoinGecko figures need a paid key; no key, request header or response body with a key is recorded here.

Markers: **[V]** verified against the named API, **[V-1]** verified by one observation, **[U]** unverified, **[Docs]** from the provider's documentation only.

## 1. CoinGecko derivatives endpoints

Base URL `https://pro-api.coingecko.com/api/v3`, key in the `x-cg-pro-api-key` header. Free keys cannot call this host.

| Endpoint | Gives | Used |
|---|---|---|
| `/derivatives` | One row per ticker, filterable and paginated | Yes: the one call for every venue row |
| `/simple/price` | Spot price, 24 h change, update time | Yes: spot beside the table |
| `/derivatives/exchanges/{id}?include_tickers=…` | A venue and its tickers | **No**: it rounds `funding_rate` to 3 decimals (Hyperliquid BTC 0.001 against 0.00125 in `/derivatives`; Binance BTCUSDT −0.002 against −0.001568) **[V 12:59]** |
| `/derivatives/underlyings` | Funding aggregated across venues | **No**: it mixes 8 h and 1 h intervals (SOL 0.004122, BTC −0.001197) **[V 13:03]** |

No endpoint gives funding-rate or open-interest history **[Docs]**. CoinGecko is snapshot only, so the view shows the current snapshot and no venue history.

### 1.1 The `/derivatives` call

```
/derivatives?coin_ids=solana,bitcoin,ethereum,hyperliquid
  &exchange_ids=binance_futures,bybit,okex_swap,hyperliquid,pacifica,backpack-futures,phoenix
  &contract_type=perpetual&per_page=250
```

- The filters `coin_ids`, `exchange_ids`, `contract_type`, `page` and `per_page` work; `per_page` is at most 250 **[V 13:01]**.
- Without filters it returns 100 rows a page with the header `total: 27713` **[V 12:59]**. The filtered call above returned 52 rows at 19:45. The app reads the `total` header and says when rows were left on a later page.
- It lists only tickers traded in the last 24 h. Unknown ids are ignored silently **[V]**.

### 1.2 Fields

| Field | Meaning | Evidence |
|---|---|---|
| `funding_rate` | Percent per the venue's own funding interval. The interval is not returned | §2.3 **[V]** |
| `open_interest` | USD **[Docs]**. Binance and Bybit: one side of the book. Hyperliquid: half of Hyperliquid's own `openInterest × mark`. Others: not checked | Binance BTCUSDT native 112,143.858 BTC × mark 46,719 = $5.239B, CoinGecko $5.232B. Bybit: CoinGecko $1.708B equals `singleOpenInterestValue` $1.710B; native `openInterestValue` $3.42B **[V 13:13]**. Hyperliquid: CoinGecko $964M, native `openInterest × mark` $1.932B **[V 13:13]**; again at 20:40, BTC 42,979.41 × 46,562 = $2,001.2M against CoinGecko $1,000.8M **[V]**. Whether Hyperliquid's own figure counts both sides is **[U]** |
| `basis` | Percent, (index − last) / last × 100. Positive means the perp trades **below** its index | Phoenix SOL: last 57.45, index 57.38 → −0.122 **[V 12:59]**. The same row's `price` does not always reproduce `basis` (a slightly different snapshot) |
| `price` | Last price, a string | **[V]** |
| `last_traded_at` | Unix seconds; in practice CoinGecko's snapshot time. Every venue shared 12:55:44, then 13:00:47 **[V]**; at 19:45 they differed by a few seconds per venue **[V]** | |
| `contract_type` | `"perpetual"` or `"futures"` | **[V]** |
| `spread` | Not understood | **[U]**; not shown |

### 1.3 Cadence and limits

- Snapshots about every 5 minutes; snapshot ages at request time were 4.5 to about 7 minutes **[V 12:59–13:21]**.
- `cache-control: max-age=30, s-maxage=30` **[V]**.
- The paid key we used allows 500 calls a minute **[Docs]**; the app makes at most 24 calls an hour (120 while CoinGecko fails).

### 1.4 Venues

- Phoenix is listed as `phoenix` **[V 12:59]**. Its `funding_rate` is Phoenix's hour in progress (§2.3), so the app never uses it; only its open interest and basis.
- Solana venues with rows: `pacifica`, `backpack-futures`, `gmx-perpetuals-v2-solana`, `bulk`, `phoenix` **[V]**. GMX (per pool, continuous funding, unit unclear) and BULK (interval unknown) are excluded.
- Drift: `drift_protocol` is listed but has no `/derivatives` rows, and `/derivatives/exchanges/drift_protocol` answers `{"error":"market not found"}` **[V 13:02]**.

## 2. Normalising to percent per hour

### 2.1 Formula

`percent per hour = funding_rate / interval_hours(venue, symbol)`. The simple annual figure is × 8,760, not compounded (06 §6.5).

At every venue used, a positive rate means longs pay shorts, as on Phoenix **[V, by sign agreement with each venue's API]**.

### 2.2 Intervals: per symbol, not per venue

| Venue | Interval | Source |
|---|---|---|
| Phoenix | 1 h | Phoenix's own API and perp account settle hourly (our private research note) |
| Hyperliquid | 1 h | `fundingHistory` prints hourly **[V 12:59]** |
| Pacifica | 1 h | `/api/v1/funding_rate/history`, `created_at` 3,600 s apart **[V 13:21]** |
| Backpack | 1 h | `/api/v1/fundingRates`, `intervalEndTimestamp` hourly **[V 13:21]** |
| Binance USDⓈ-M | per symbol | `GET https://fapi.binance.com/fapi/v1/fundingInfo` (one call, about 840 symbols): SOLUSDT, BTCUSDT, ETHUSDT 8 h; **HYPEUSDT 4 h** **[V 13:07, again 19:45]**. A symbol missing from the list is said to use 8 h **[U]** |
| Bybit linear | per symbol | `GET https://api.bybit.com/v5/market/instruments-info?category=linear&symbol=` → `fundingInterval` in minutes: 480 for SOLUSDT, BTCUSDT, ETHUSDT, HYPEUSDT **[V 13:07, again 19:45]**; 240 for XAUUSDT |
| OKX swaps | per contract | `GET /api/v5/public/funding-rate?instId=`: `fundingTime − prevFundingTime` is 8 h for SOL, BTC, ETH and HYPE-USDT-SWAP **[V 19:45]**. OKX changes a contract's interval by announcement. `www.okx.com` did not answer from one machine, `my.okx.com` did |

The app reads Binance, Bybit and OKX at run time and refreshes about every 6 hours. When a read is missing it uses the committed table of the 11 Dec values above for Binance and Bybit (`KNOWN_INTERVALS` in `apps/web/lib/venues/model.ts`), and otherwise assumes 8 h, flags the row unverified and does not compare it with Phoenix.

**From a US-hosted server** (2026-12-11 about 21:05): `fapi.binance.com` answered HTTP 451 and `api.bybit.com` HTTP 403; `www.okx.com`, `my.okx.com` and `pro-api.coingecko.com` answered 200 **[V-1]**. So on such a server the Binance and Bybit intervals always come from the table.

### 2.3 What CoinGecko's `funding_rate` is at each venue

Checked by comparing CoinGecko's snapshot time with each venue's own prints.

| Venue | CoinGecko's figure | Evidence |
|---|---|---|
| Hyperliquid | Last **settled** hourly print × 100 | Snapshot 12:55: SOL 0.00043645 = the 12:00 print 0.0000043645; the live predicted rate was −0.0000240 **[V 12:59]**. Snapshot 13:05: the 13:00 print **[V 13:10]** |
| Pacifica | The hour **in progress** × 100 | Snapshot 13:15: SOL 0.00089793 = native `funding` 0.00000898; the 12:00 settled print 0.0000125 does not match **[V 13:21]** |
| Backpack | The interval **in progress** × 100 | Snapshot 12:55: SOL 0.00125 = the interval ending 13:00 (0.0000125); the 12:00 print was 0.000009031 **[V 13:07]** |
| Binance | Live estimate for the interval **in progress** × 100 | Snapshot 12:55: BTCUSDT −0.001568 against `premiumIndex.lastFundingRate` −0.00001286; the 08:00 settlement was +0.00002755 **[V 12:59]** |
| Bybit | Live estimate × 100 | SOLUSDT −0.006974 against ticker `fundingRate` −0.00007119 **[V 12:59]** |
| OKX | The current period's `fundingRate` × 100, not `settFundingRate` | SOL 0.01 = `fundingRate` 0.0001 × 100 **[V 19:45]** |
| Phoenix | The hour **in progress**, not the applied print | Snapshot 12:55: BTC 0.0012604, against the 13:00 print 0.001262 and the 12:00 print 0.001235 **[V 12:59]** |

So each venue figure is tagged "settled" (Hyperliquid) or "in progress" (the others), and Phoenix's figure is always its last applied print from Phoenix's own API.

### 2.4 Worked example (SOL, snapshot 13:05)

| Venue | CoinGecko value | Interval | % per hour | Simple annual |
|---|---|---|---|---|
| Phoenix, applied 13:00 print | (0.001220, Phoenix's API) | 1 h | 0.001220 | 10.69 % |
| Hyperliquid, settled | 0.00038902 | 1 h | 0.000389 | 3.41 % |
| Binance SOLUSDT, in progress | 0.002191 | 8 h | 0.000274 | 2.40 % |
| OKX SOL-USDT-SWAP, in progress | 0.0015047 | 8 h | 0.000188 | 1.65 % |

Phoenix minus Hyperliquid was 0.000831 % per hour, about 7.3 % a year. At 19:50 the same day every SOL venue sat at its baseline (0.00125 %/h), and the gap was −0.11 % a year: the gap moves with the market.

## 3. What is preliminary

- Hyperliquid's own `openInterest` definition **[U]**.
- Binance's 8 h default for an unlisted symbol **[U]**.
- The intervals can change; the table is a snapshot of 2026-12-11 and is used only when a live read is missing.
