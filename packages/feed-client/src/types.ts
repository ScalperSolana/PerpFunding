/**
 * Shared funding types of the app. Every value that crosses JSON is a string (WAD, as a decimal
 * integer) or an integer number of seconds; rates are never JS floats (engineering-rules §4).
 *
 * Before deployment every rate here is Phoenix's own published hourly print, read from its public
 * API and labelled "Phoenix, external" (06 §6.5). None is a rate applied by this protocol.
 */

/** One hourly Phoenix print, as the API publishes it. */
export interface Print {
  /** Settlement time, unix seconds, as the API stamps it. */
  ts: number;
  /** The hour boundary the print settles: floor(ts / 3600) × 3600. */
  boundary: number;
  /** The API's string, percent per hour, unchanged. */
  pct: string;
  /** The same rate as a fraction of notional, WAD (1e18). */
  wad: bigint;
  /**
   * True when the print settled 300 s or more after its boundary. 05 §5.7 matches an API print to
   * a boundary only inside that window; such a print is reported as unmatched.
   */
  late: boolean;
}

/** JSON form of a print. */
export interface PrintJson {
  ts: number;
  boundary: number;
  pct: string;
  wad: string;
  late: boolean;
}

/** A mean of real prints over a window ending at the last print's boundary. */
export interface MeanJson {
  /** Mean rate per hour, WAD, truncated toward zero. Null when the window holds no print. */
  wad: string | null;
  /** Prints inside the window. */
  count: number;
  /** Hours in the window (24, 168, 720): `count` below this means hours are missing. */
  hours: number;
}

export type MeanWindow = "h24" | "d7" | "d30";

export interface MarketFundingOk {
  symbol: string;
  ok: true;
  last: PrintJson;
  means: Record<MeanWindow, MeanJson>;
  /** The most recent prints, oldest first, at most `RECENT_PRINTS`. */
  recent: PrintJson[];
  /** Hour boundaries inside the fetched range that have no print. */
  missing: number[];
  /** When this market was last read from Phoenix, unix seconds. */
  fetchedAt: number;
  /** Set when the latest read failed and this is the previous good read. */
  staleReason?: string;
}

export interface MarketFundingErr {
  symbol: string;
  ok: false;
  error: string;
  fetchedAt: number;
}

export type MarketFunding = MarketFundingOk | MarketFundingErr;

/** What the app's `/api/funding` route returns. */
export interface FundingSnapshot {
  source: "phoenix-external";
  /** Server time when the snapshot was assembled, unix seconds. */
  generatedAt: number;
  markets: MarketFunding[];
}

/** Prints kept for the sparkline: 7 days. */
export const RECENT_PRINTS = 168;

/** What the app's `/api/funding/history` route returns: one market's full cached history. */
export type MarketHistory =
  | {
      source: "phoenix-external";
      symbol: string;
      ok: true;
      /** Every print of the last 31 days, oldest first. */
      prints: PrintJson[];
      fetchedAt: number;
      staleReason?: string;
    }
  | { source: "phoenix-external"; symbol: string; ok: false; error: string; fetchedAt: number };
