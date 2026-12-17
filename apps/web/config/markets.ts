/**
 * Markets the app shows. Founder instruction, 2026-12-09: SOL, BTC, ETH and HYPE.
 *
 * 01 §1.2 lists SOL, BTC and ETH for the MVP and 01 §1.3 puts other Phoenix markets out of it.
 * HYPE is shown as Phoenix's external funding history only; it has no protocol market. Open
 * question Q50 records the difference.
 *
 * `symbol` is the Phoenix API symbol (05 §5.7): `SOL`, not `SOL-PERP`.
 */
export interface MarketConfig {
  symbol: string;
  name: string;
  /** In the MVP scope of 01 §1.2. */
  mvp: boolean;
  /** Phoenix's asset id, the `Market` seed (09 §9.1). Read from the committed mainnet sample
   * `docs/spec/research/data/pam-entries-0-2-after.b64` (entries 0 to 2). None for HYPE. */
  assetId?: number;
}

export const MARKETS: readonly MarketConfig[] = [
  { symbol: "SOL", name: "Solana", mvp: true, assetId: 0 },
  { symbol: "BTC", name: "Bitcoin", mvp: true, assetId: 1 },
  { symbol: "ETH", name: "Ether", mvp: true, assetId: 2 },
  { symbol: "HYPE", name: "Hyperliquid", mvp: false },
];
