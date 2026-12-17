/**
 * Public edition: only the Phoenix API's percent-to-WAD conversion. The source model and the
 * Phoenix simulator used by the backtests are part of the private pricing model.
 */

/** Convert the API's `fundingRatePercentage` (percent per hour, decimal string) to WAD exactly. */
export function percentToWad(pct: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(pct.trim());
  if (!m) throw new Error(`not a decimal: ${pct}`);
  const frac = (m[3] ?? "").padEnd(16, "0");
  if (frac.length > 16) throw new Error(`more than 16 decimals: ${pct}`);
  const v = BigInt(m[2] ?? "0") * 10n ** 16n + BigInt(frac);
  return m[1] === "-" ? -v : v;
}
