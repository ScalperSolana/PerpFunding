# The private pricing model

In this public edition, `src/indicative.ts`, `src/ticket.ts` and `src/hedge.ts` are stubs. Their types and input checks are real; every function that prices throws `PrivateModelError`.

The private module computes the fixed rate a pool quotes (its curve, around an anchor built from Phoenix's hourly prints), the ticket's fees, margins, profit or loss per print and early-close value, and the Hedge proposal for a Phoenix perp position. Its reference implementation, backtests and test vectors live in the private `packages/quant`.

The same maths runs on-chain in the PerpFunding program, and in the browser as a compiled WebAssembly file (`funding_math_wasm.wasm`, loaded by `packages/sdk`). Live: https://perpfunding.trade/app/trade and `/app/hedge` (`/app/curve` redirects to `/app/trade` since the markets went live). As a black box over HTTP: `GET https://perpfunding.trade/api/v1/markets/{SOL|ETH|BTC}/quote` and `…/curve`.

The full source is available to the hackathon judges on request.
