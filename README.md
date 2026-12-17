# PerpFunding

**Lock the funding rate of a Phoenix perpetual on Solana.** Live: **https://perpfunding.trade**

Funding on a perpetual changes every hour, so a perp trader never knows what holding a position will cost. PerpFunding is a fixed-for-floating swap on the hourly funding rate of Phoenix, a perp exchange on Solana:

- You lock a fixed hourly rate for 1 to 31 days, with USDC margin.
- A USDC liquidity pool takes the other side and quotes the fixed rate.
- The on-chain program reads each hourly print from Phoenix's own account, so nobody posts the rate by hand.

**Status: live on Solana devnet with test USDC since 11 Dec 2026, at https://perpfunding.trade.** Not on mainnet and not audited. Not financial advice.

![Funding across venues: BTC, where Phoenix's rate sits above every other venue](docs/screenshots/venues-btc-desktop.png)

Demo video: linked from our hackathon submission.

## Hackathon

CoinGecko × Superteam **Long Tail** hackathon, **Trading & Financial Markets** track.

Built 5–14 Dec 2026 in a private repository; judges can get read access on request.

This public repository is the **app layer**: the web app, every CoinGecko call, the data pipeline, and how spreads and arbitrage are shown. The pricing **models** and the on-chain program are private and replaced here by stubs (see [What is public and what is private](#what-is-public-and-what-is-private)).

**Funding across venues** (`/app/venues`) puts Phoenix's hourly funding next to six other perp venues (Binance, Bybit, OKX, Hyperliquid, Pacifica and Backpack) on one scale, percent per hour, using CoinGecko's derivatives data. It shows where Phoenix pays more or less than the rest. If Phoenix's rate looks worth locking, **Lock this rate** opens that market's ticket.

**Spread** (`/app/spreads`) puts two venues' funding for one asset side by side, per hour, and shows the gap between them: pick SOL, BTC, ETH or HYPE and any two of Phoenix, Binance, Bybit, OKX, Hyperliquid, Pacifica and Backpack, every rate from CoinGecko's `/derivatives`. **Arbitrage** (`/app/arbitrage`) ranks every venue pair of an asset by that gap (short the higher rate, long the lower), flags pairs that compare an hour in progress with a settled hour, and plans the picked pair: the carry at today's gap, fees, capital and the steps. Where one leg is Phoenix, **Lock the Phoenix leg** opens the existing Phoenix market's ticket on the right side (Short Floating when Phoenix pays more, Long Floating when the other venue does), so the Phoenix funding is fixed while the other venue's stays floating. The native spread swap that would lock both sides is designed but not on-chain yet.

**Fixed carry** (`/app/carry`) prices a three-leg carry trade on one market: buy spot, short the Phoenix perp, lock its funding with a swap.

## Try it (about 5 minutes)

1. **Open https://perpfunding.trade/app and connect a wallet on devnet.** Either:
   - choose the **PerpFunding test wallet** in the Connect menu: a throwaway key the app creates and keeps in this browser, nothing to install; or
   - switch your own wallet to Solana devnet (in Phantom: Settings → Developer Settings → Testnet Mode, then Solana Devnet) and connect it.
2. **Get test funds.** Open **Wallet** and press **Get 10,000 test USDC and 0.05 SOL**. One grant per wallet per 24 hours and one per connection per hour; the faucet also has a daily total.
3. **Compare venues.** Open **Venues** (under **More** on a phone), or go straight to https://perpfunding.trade/app/venues?market=SOL.
   - The page opens on the market with the widest gap between Phoenix and another venue.
   - Phoenix's last applied hourly print is the first row. Below it, each venue's rate is converted to percent per hour, with the gap to Phoenix per hour and per year.
4. **Lock a rate.** Press **Lock this rate** on SOL or ETH. It opens that market's ticket.
   - **Long Floating**: you receive Phoenix's hourly print and pay the fixed rate. A trader long SOL-PERP on Phoenix pays the print, so this locks their funding cost. **Short Floating** is the opposite.
   - Pick a size (100 to 10,000 USDC) and an expiry, then sign in your wallet.
   - The position appears under **Positions**, with its profit or loss.

Markets:

- **SOL and ETH** trade since about 15:00 UTC on 12 Dec 2026, after a 24-hour warm-up of hourly prints. Each pool holds about 110,000 test USDC, above the 100,000 a pool needs before it takes positions.
- **BTC** opens on 18 Dec (a 168-print warm-up). Until a market opens, its **Lock this rate** button is disabled and says when it opens.
- **HYPE** is shown for comparison only: it has no PerpFunding market.

## What is public and what is private

| Public (this repository) | Private (available to judges on request) |
|---|---|
| `apps/web`: the whole Next.js app, every page and `/api/*` route, components, tests | `programs/`: the on-chain program (positions, margin, cover, liquidation, settlement, pool, the direct read of Phoenix's account) |
| `apps/web/lib/venues`, `lib/spread`, `lib/server`: CoinGecko calls, caching, unit conversion, spread ranking, the arbitrage planner | `crates/`: the protocol's exact integer maths (quote curve, feed and anchor, PnL, pool NAV, close marks) and its WebAssembly build |
| `packages/feed-client`: Phoenix funding reads, formats and statistics | The pricing model in `packages/feed-client` (`indicative.ts`, `ticket.ts`, `hedge.ts`: **stubs here**) and `packages/quant` (reference model, backtests, test vectors) |
| `packages/sdk`: addresses, instruction builders, account and event decoders, the WebAssembly loader | The keeper (hourly sync, liquidations, settlements), the sentinel, the relay that copies Phoenix mainnet to devnet, the faucet, the indexer and read API |
| `packages/quant`: constants, the tuned parameters (also readable in every market account on devnet), WAD helpers, the fee and margin rules (N × bps) | The specification, the design of the spread swap (phases S2 to S5) and the deployment |

Section numbers such as 06 §6.5 in code comments refer to our private specification.

## Architecture

```mermaid
flowchart LR
  CG["CoinGecko API<br>/derivatives, /simple/price"] --> SRV["Next.js server<br>lib/venues: 5-min cache"]
  EX["Binance / Bybit / OKX<br>funding intervals"] --> SRV
  PHX["Phoenix API<br>hourly prints"] --> SRV
  SRV --> API["/api/venues, /api/pairs"]
  API --> UI["Venues, Spread, Arbitrage, Carry pages"]
  UI -- "Lock this rate" --> T["Trade ticket"]
  T -. "quotes, signing" .-> PRIV[["Private module:<br>program + maths WASM + keeper"]]
  PRIV --> SOL[("Solana devnet program")]
```

## Built with the CoinGecko API

| File | What it does |
|---|---|
| [`apps/web/lib/venues/model.ts`](apps/web/lib/venues/model.ts) | API host and key header (`coingeckoApi`); builds the single filtered `/derivatives` call (`coin_ids=solana,bitcoin,ethereum,hyperliquid`, `exchange_ids` for 7 venues, `contract_type=perpetual`, one page) and `/simple/price` with the 24 h change; validates the rows (zod), maps the venues, converts percent per interval into WAD per hour |
| [`apps/web/lib/venues/source.ts`](apps/web/lib/venues/source.ts) | Fetching and caching: refresh every 300 s (`CG_REFRESH_S`), after a failure retry every 60 s at most (`CG_ERROR_RETRY_S`, 120 calls an hour at worst), 15 s timeout, last good data kept and marked stale, `total` header check, funding intervals from Binance, Bybit and OKX about every 6 h; error text never contains the key |
| [`apps/web/lib/server/venues.ts`](apps/web/lib/server/venues.ts) | One shared cache per server process (on `globalThis`); the key is read from `COINGECKO_API_KEY` on the server only |
| [`apps/web/app/api/venues/route.ts`](apps/web/app/api/venues/route.ts), [`apps/web/app/api/pairs/route.ts`](apps/web/app/api/pairs/route.ts) | Public JSON endpoints built from the cache (visitors never trigger a CoinGecko call) |
| [`apps/web/lib/spread/cg.ts`](apps/web/lib/spread/cg.ts), [`pairs.ts`](apps/web/lib/spread/pairs.ts), [`math.ts`](apps/web/lib/spread/math.ts) | Spread legs from CoinGecko rows, pair ranking by gap, the "mixed" flag (in progress against settled), staleness after 720 s, the arbitrage planner |
| [`apps/web/components/venues/Venues.tsx`](apps/web/components/venues/Venues.tsx), [`spread/Spread.tsx`](apps/web/components/spread/Spread.tsx), [`spread/Arbitrage.tsx`](apps/web/components/spread/Arbitrage.tsx), [`spread/parts.tsx`](apps/web/components/spread/parts.tsx), [`carry/Carry.tsx`](apps/web/components/carry/Carry.tsx) | How the data is shown: "CoinGecko" labels, snapshot age, stale badge, the basis sign explained |
| [`apps/web/app/page.tsx`](apps/web/app/page.tsx) (footer) | Attribution: "Data powered by CoinGecko", linked to coingecko.com/en/api |
| [`apps/web/test/venues*.test.ts`](apps/web/test/), `spread*.test.ts`, [`fixtures/venues/cg-*.json`](apps/web/test/fixtures/venues/) | Tests on saved CoinGecko responses |

The evidence behind the unit conversion (what each venue's `funding_rate` means, intervals per symbol, open-interest definitions) is in [docs/coingecko-venues-research.md](docs/coingecko-venues-research.md).

### How the CoinGecko API is used

All the venue data comes from CoinGecko's Pro API (`pro-api.coingecko.com`). The app's server makes the calls and caches them; the key never reaches the browser, and a visitor never causes a CoinGecko request.

- **`/derivatives`**, one filtered call for every market and venue:
  - `coin_ids=solana,bitcoin,ethereum,hyperliquid`;
  - `exchange_ids` for Binance Futures, Bybit, OKX swaps, Hyperliquid, Pacifica, Backpack and Phoenix;
  - `contract_type=perpetual`;
  - from each whitelisted ticker it takes `funding_rate`, `open_interest`, `basis` and the row's time.
- **`/simple/price`** with `include_24hr_change`: the spot price and 24 h change of each market.
- **Cadence.** One `/derivatives` and one `/simple/price` call at most every 5 minutes, shared by every visitor (CoinGecko refreshes this data about every 5 minutes). At most 120 calls an hour while CoinGecko fails, and none without a key. Fixed carry, Spread and Arbitrage read the same cache and make no CoinGecko call of their own.

**Making the numbers comparable.** CoinGecko's `funding_rate` is a percent per the venue's own funding interval, and CoinGecko does not say what that interval is. The view:

- finds each symbol's interval:
  - Binance `fundingInfo`, Bybit `instruments-info` and OKX `funding-rate` (`fundingTime − prevFundingTime`), read about every 6 hours. Intervals are per symbol: Binance's HYPE pays every 4 h, its SOL, BTC and ETH every 8 h;
  - Hyperliquid, Pacifica and Backpack pay hourly;
  - when a venue's API does not answer (Binance and Bybit refuse servers hosted in the US), the interval comes from a committed table of the values read on 11 Dec, and the row carries a **schedule** tag;
  - with neither, 8 h is assumed, the row is marked **unverified** and it is not compared with Phoenix;
- divides by the interval to get percent per hour, the unit Phoenix pays in (0.0100 % per 8 h = 0.00125 % per hour), and shows a simple annual figure (× 8,760, not compounded);
- shows each venue's own figure and interval next to the hourly one;
- tags each rate **settled** (Hyperliquid: its last hourly print) or **in progress** (Binance, Bybit, OKX, Pacifica, Backpack: the running figure for an interval not yet over);
- shows **Gap vs Phoenix** (Phoenix − venue, so positive means Phoenix's rate is the higher) per hour and per year, with a **Diverges** badge when the gap is wider than 0.001 % per hour (about 8.76 % a year);
- shows open interest as CoinGecko reports it, with what it counts: one side of the book at Binance and Bybit, half of Hyperliquid's own figure at Hyperliquid, not checked at the others;
- shows basis with its sign explained: CoinGecko's (index − last) / last, so positive means the perp trades _below_ its index;
- shows each row's age from its own CoinGecko time. When CoinGecko cannot be reached, the last good figures stay on screen, marked stale;
- labels every figure taken from CoinGecko as CoinGecko's. CoinGecko is credited once, in the homepage footer: "Data powered by CoinGecko", linked to coingecko.com/en/api.

**On Venues and Fixed carry, Phoenix's own rate never comes from CoinGecko.** Phoenix's row is its last _applied_ hourly print, from Phoenix's API: the number PerpFunding settles on. CoinGecko's Phoenix figure is the hour still in progress, so only its open interest and basis are used.

**Spread and Arbitrage are CoinGecko-only.** Every rate on both pages is CoinGecko's `/derivatives` row, Phoenix's included, which is labelled **hour in progress** there (it is not the applied print Venues shows). Each is divided per hour by the venue's interval as above. A pair that compares an hour in progress with a settled hour (anything against Hyperliquid) is flagged **mixed**, and pairs with an assumed interval are left out of the ranking. CoinGecko keeps no funding history, so these pages show the current snapshot only.

CoinGecko keeps no funding history. The venues chart therefore shows Phoenix's own hourly prints for the past 24 hours, 7 days or 30 days, beside a strip of every venue's current hourly rate.

**Lock this rate** links to the market's ticket only when the market takes new positions, the network read is current and the pool can take an open. Otherwise the button is disabled with the reason (warm-up and when it ends, pool below its minimum, network not answering, and so on).

**The arbitrage planner** is public: carry = gap × notional × hours, minus each venue's fees (Phoenix's and Hyperliquid's published base-tier taker fees; the other venues' fees, the slippage and the leverage are assumptions, marked so and editable).

## The private module

The private module is what makes PerpFunding a market rather than a dashboard:

- **The on-chain program** holds every position's USDC margin and settles each hour on Phoenix's own funding print, read directly from Phoenix's account. It runs the pool, the margin and cover checks, liquidations, settlement at expiry and fee vesting.
- **The pricing curve** the pool quotes from: the fixed rate for each side, size and expiry, around an anchor built from Phoenix's past prints, moved by the pool's positions.
- **The pool and margin maths**, in exact integers, with every rounding against the trader.
- **The keeper** that syncs every market on the hour and sends liquidations and settlements, plus a read-only sentinel.

The same maths runs on-chain and, compiled to WebAssembly, in the browser, so the ticket quotes exactly what the program will compute. As a black box over HTTP, the live read API serves quotes:

- `GET https://perpfunding.trade/api/v1/markets/{SOL|ETH|BTC}/quote?side=long|short&notional=…&expiry=…`
- `GET https://perpfunding.trade/api/v1/markets/{SOL|ETH|BTC}/curve?size=…`

In this repository the model's TypeScript entry points (`packages/feed-client/src/indicative.ts`, `ticket.ts`, `hedge.ts`) are stubs with the real types: their pricing functions throw `PrivateModelError`, and the three views that call them (Curve, Hedge, and the pre-launch Trade ticket) show "This view uses our private pricing model. See it live →" with a link to the same page on the live site. See [packages/feed-client/PRIVATE.md](packages/feed-client/PRIVATE.md). The full source is available to judges on request.

## Run it locally

This runs the web app on your machine against the live devnet deployment: the same program, pools and read API as https://perpfunding.trade. You need Node 24 or later and pnpm 11 (`corepack enable`). No Rust is needed.

```sh
git clone https://github.com/ScalperSolana/PerpFunding.git
cd PerpFunding
corepack enable && pnpm install
cp apps/web/.env.example apps/web/.env.local   # put your key in COINGECKO_API_KEY; never commit it
pnpm --filter @funding/web dev                  # http://localhost:3100/app/venues, /app/spreads, /app/arbitrage
pnpm --filter @funding/web test                 # CoinGecko tests run on saved responses, no key needed
```

- [`apps/web/.env.example`](apps/web/.env.example) lists every variable a local run needs, already set for devnet. Only `COINGECKO_API_KEY` is blank. Without a key the venue view shows Phoenix only and makes no CoinGecko request, and Spread and Arbitrage show no venue rates.
- **Which CoinGecko key.** The app calls the Pro API (`pro-api.coingecko.com`, header `x-cg-pro-api-key`). For a free Demo key, also set `COINGECKO_BASE_URL=https://api.coingecko.com/api/v3` and `COINGECKO_KEY_HEADER=x-cg-demo-api-key`. We have not checked a Demo key: the Demo plan may not accept the filtered `/derivatives` call (`coin_ids` and `exchange_ids`) that this view makes. If it refuses, the page says so and shows Phoenix only; the tests and the live site show the Pro call working.
- **Signing locally** needs the program's maths compiled to WebAssembly. Its source is private, but the compiled file is public (every visitor of the live site downloads it). `pnpm --filter @funding/web wasm:live` downloads it into `apps/web/public/` and checks a pinned sha256; restart `dev` afterwards. Without it the app runs with signing off and **Lock this rate** stays disabled. If the live site ships a new build, the pin no longer matches and the script writes nothing. To trade, the live site is simpler.
- The faucet runs only on the deployment. Get test funds on https://perpfunding.trade/app/wallet; they are on the same devnet, so the same wallet works locally.
- Tests: `pnpm --filter @funding/web test`. The venue tests run on saved CoinGecko responses (`apps/web/test/fixtures/venues/`); the spread tests on saved Phoenix and Hyperliquid responses (`apps/web/test/fixtures/spread/`). `pnpm -r typecheck` checks every package.

**What works locally:** the landing page, `/app/venues`, `/app/spreads`, `/app/arbitrage` (ranking and planner), `/app/carry`, the markets overview `/app` and `/app/positions` (read from the live API), and `/api/venues`, `/api/pairs`, `/api/spreads`, `/api/funding`.

**What needs the private module:**

- With `.env.local` copied from the example (the devnet deployment, as above): `/app/curve` redirects to `/app/trade`, as on the live site. The Trade terminal reads the live markets; its quotes and signing need the WebAssembly file above. Hedge reads a Phoenix account and then shows the private-model notice instead of the proposal.
- Without `.env.local` (the pre-launch mode, no network): Curve and the Trade ticket show the private-model notice, beside Phoenix's real prints.

## Screenshots

| SOL across venues | The SOL ticket that **Lock this rate** opens |
|---|---|
| ![SOL across venues: every rate per hour, with its own figure, the gap to Phoenix, open interest, basis and age](docs/screenshots/venues-sol-table.png) | ![The SOL ticket: Phoenix's applied prints and the fixed-rate quote](docs/screenshots/trade-sol.png) |

<img src="docs/screenshots/venues-sol-phone.png" alt="Funding across venues for SOL on a phone" width="300">

The screenshots were taken on 11 Dec, during the warm-up, so **Lock this rate** is disabled in them and says when the market opens.

### Spread, Arbitrage and Fixed carry

| SOL: Phoenix minus Hyperliquid, from CoinGecko | Arbitrage: every SOL venue pair ranked by the gap, and the planner |
|---|---|
| ![SOL spread: both CoinGecko legs per hour with their kind, the gap, the direction and Lock the Phoenix leg](docs/screenshots/spread-sol-desktop.png) | ![Arbitrage: 21 SOL venue pairs ranked by the gap per hour, mixed pairs flagged, the planner for the top pair](docs/screenshots/arbitrage-sol-desktop.png) |

| Spread on a phone | Fixed carry on a phone: step 1 buys spot on Jupiter, step 2 shorts the perp on Phoenix |
|---|---|
| <img src="docs/screenshots/spread-sol-phone.png" alt="The SOL spread on a phone" width="300"> | <img src="docs/screenshots/carry-sol-phone.png" alt="Fixed carry on a phone" width="300"> |

Spread and Arbitrage are read-only (phase S1 of the design):

- **Live:** CoinGecko's current rate per venue (a snapshot about every 5 minutes), per hour, the gaps, the ranking and the flags.
- **Live on the test network:** **Lock the Phoenix leg**, labelled as PerpFunding's own quote, which fills the existing market's Trade ticket with its real quote (SOL and ETH now; BTC after its warm-up ends on 18 Dec).
- **Indicative:** every planner figure. The carry is the current gap × notional × hours; the gap moves every funding interval and can change sign.
- **Not built:** the spread swap that would lock both sides, so there is no spread quote and no locked spread. It needs new program accounts and a Hyperliquid reporter (phases S2 to S5, after the hackathon).

## How Solana is used

- **A Solana program does the trading.** Rust with Pinocchio, deployed on devnet at `GSygvnDx98Aa5Dg7BswavEPUyvu8b55LR2Rm8o7vFtDb` (private source). Markets, positions, margin and the liquidity pool are program accounts; margin is an SPL token (test USDC).
- **The rate comes from Phoenix's own account.** Every hour a sync instruction reads the market's entry in Phoenix's perp account and applies that hour's funding print. Anyone can send it; a keeper does it on the hour. On devnet a relay copies each market's entry from Phoenix's mainnet account into a devnet copy every few seconds, so the devnet markets settle on Phoenix's real funding.
- **Wallets sign.** The app connects any Wallet Standard wallet (Phantom, Solflare, Backpack and others) or the browser-only test wallet. You sign opening and closing positions, adding or removing margin, and pool deposits and withdrawals yourself; the app holds no key.
- **Mainnet reads.** The Hedge page reads a trader's Phoenix positions and Phoenix's mark prices on mainnet and shows what locking their funding would change.
- **CoinGecko is not used on-chain.** It feeds the comparison views only; the program settles on Phoenix's print.

## Limits

- CoinGecko's data is a snapshot taken about every 5 minutes. Rates _in progress_ can move before their interval ends.
- There is no funding history for the other venues: CoinGecko has none, and the view does not record any.
- Drift is listed by CoinGecko but returns no derivatives data, so it shows "not covered by CoinGecko".
- Spread and Arbitrage: no spread swap exists yet, so only the Phoenix side can be locked (with the existing market) and the other venue's funding stays floating; you open both perps yourself, and the two legs are never atomic. The links to venues other than Phoenix open the venue's site, not the market.
- Devnet only, with test USDC. The program is not audited.
- This repository is a snapshot of the app layer for the judges; the live site may be newer.

## Team

Built by the PerpFunding founders (GitHub: pratikkale26, ScalperSolana).

## Licence and credits

All rights reserved; see [LICENSE](LICENSE). Credits: see [NOTICE](NOTICE).
