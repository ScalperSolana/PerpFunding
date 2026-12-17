import { MARKETS } from "@/config/markets";

/** Markets the ticket offers: those with a planned rate market (01 §1.2). HYPE is display only (Q50). */
export const TRADE_MARKETS = MARKETS.filter((m) => m.mvp);
