/** Notional input of the Curve screen and the markets it covers. Shared by the page and the client. */

import { MARKETS } from "@/config/markets";

export const USDC = 1_000_000n;

/** Markets with a planned pool (01 §1.2). HYPE is Phoenix data only (open question Q50). */
export const CURVE_MARKETS = MARKETS.filter((m) => m.mvp);

/** Whole or decimal USDC (commas allowed, at most 6 decimals) to atoms. Null when not a number. */
export function parseUsdc(s: string): bigint | null {
  const t = s.replace(/[,\s]/g, "");
  const m = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(t);
  if (!m) return null;
  return BigInt(m[1]!) * USDC + BigInt((m[2] ?? "").padEnd(6, "0"));
}

/** Atoms as USDC text with trailing zeros of the fraction dropped: "1000", "1,000.5". */
export function usdcText(atoms: bigint, group: boolean): string {
  const whole = atoms / USDC;
  const frac = (atoms % USDC).toString().padStart(6, "0").replace(/0+$/, "");
  const w = group ? whole.toLocaleString("en-US") : whole.toString();
  return frac ? `${w}.${frac}` : w;
}
