/**
 * The Trade ticket's numbers before any pool exists: fee, margins, profit or loss per hour and
 * early-close value around the indicative quote.
 *
 * Public edition: a stub. The types and the two input checks (`hedgeExpiry`, `inputProblems`)
 * are real, so the ticket form still validates; `ticket` throws `PrivateModelError`. The model is
 * private (../PRIVATE.md); the live site runs it at https://perpfunding.trade/app/trade.
 */

import {
  DEFAULTS,
  MAX_TENOR_PRINTS,
  MIN_TENOR_PRINTS,
  type MarketParams,
} from "@funding/quant/params";
import type { Side } from "@funding/quant/pnl";
import { validExpiries, type Expiry } from "./expiries.ts";
import { usdc } from "./money.ts";
import { PrivateModelError } from "./private.ts";

export type { Side } from "@funding/quant/pnl";

/** Hedge proposes the nearest valid expiry at least this many prints away. */
export const HEDGE_MIN_TENOR = 168;

/** The nearest valid expiry at least 168 prints from `lastBoundary`. */
export function hedgeExpiry(lastBoundary: number): Expiry {
  const e = validExpiries(lastBoundary).find((x) => x.prints >= HEDGE_MIN_TENOR);
  if (e === undefined) throw new Error("no expiry 168 prints away"); // unreachable: 744 ≥ 168 + 24
  return e;
}

export interface TicketInput {
  side: Side;
  /** Notional, atoms. */
  notional: bigint;
  /** Margin the user posts, atoms; `null` means the default, the initial margin. */
  margin: bigint | null;
  /** Prints from the last boundary to the expiry. */
  tenor: number;
  /** The indicative anchor, WAD. */
  anchor: bigint;
  /** The latest real Phoenix print, raw, WAD. */
  latestPrint: bigint;
  params?: Readonly<MarketParams>;
}

/** Inputs refused before any quote exists, in plain words. The ticket prices nothing while one holds. */
export function inputProblems(
  notional: bigint,
  tenor: number,
  params: Readonly<MarketParams> = DEFAULTS,
): string[] {
  const out: string[] = [];
  if (notional < params.minNotional || notional > params.maxNotional) {
    out.push(
      `Notional must be ${usdc(params.minNotional, 0)} to ${usdc(params.maxNotional, 0)} USDC.`,
    );
  }
  const t = BigInt(Number.isSafeInteger(tenor) ? tenor : -1);
  if (t < MIN_TENOR_PRINTS || t > MAX_TENOR_PRINTS) {
    out.push(`The expiry must be ${MIN_TENOR_PRINTS} to ${MAX_TENOR_PRINTS} prints away.`);
  }
  return out;
}

export type PrintCase = "cap-low" | "latest" | "fixed" | "cap-high";

export interface PnlRow {
  case: PrintCase;
  /** The print as it would be applied, WAD. */
  print: bigint;
  /** The print before the cap. */
  raw: bigint;
  /** Where the applied print sits against the fixed rate. */
  vsFixed: -1 | 0 | 1;
  /** Profit or loss of one applied print, atoms. */
  pnl: bigint;
}

export interface CloseNow {
  /** Unwind quote, WAD. */
  fUnwind: bigint;
  /** Mark-to-market of the remaining prints, atoms. */
  pnlMtm: bigint;
  /** The close fee charged, atoms. */
  closeFee: bigint;
  /** Paid back to the owner, atoms. */
  payout: bigint;
}

export interface Ticket {
  /** Indicative fixed rate per hour, WAD. */
  quote: bigint;
  /** Within the cap; otherwise an open would fail. */
  withinCap: boolean;
  cap: bigint;
  fee: bigint;
  feeBps: bigint;
  closeFeeBps: bigint;
  im: bigint;
  mm: bigint;
  imBps: bigint;
  mmBps: bigint;
  /** The margin used: the input, or `im` when none was given. */
  margin: bigint;
  /** Further reasons an open would be refused, in plain words. */
  problems: string[];
  /** Profit or loss of one applied print at four reference prints, ascending. */
  pnlPerHour: PnlRow[];
  /** The largest change one print can make, atoms. */
  worstPrintMove: bigint;
  /** Closing straight after opening with nothing changed; null outside the cap. */
  closeNow: CloseNow | null;
}

/** The ticket for one set of inputs. Private model. */
export function ticket(_x: TicketInput): Ticket {
  throw new PrivateModelError("/app/trade");
}
