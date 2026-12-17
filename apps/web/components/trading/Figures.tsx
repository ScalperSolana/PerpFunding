import { pct, signedPct, simpleAnnual, usdc } from "@funding/feed-client";
import { glyph, shownSign, tone } from "@/lib/sign";
import styles from "./Trading.module.css";

/**
 * A signed USDC amount: the sign is carried by +/−, a glyph and the up/down colour together,
 * never by colour alone. An amount that rounds to zero is neutral.
 */
export function Amount({ atoms, dp = 2 }: { atoms: bigint; dp?: number }) {
  const text = usdc(atoms, dp, true);
  const s = shownSign(text);
  return (
    <span className={`num ${tone(s)}`}>
      <span aria-hidden="true">{glyph(s)}</span>
      {text} USDC
    </span>
  );
}

/** An hourly rate with its sign three ways (as the Overview's RateFigure). */
export function Rate({ wad, dp = 6 }: { wad: bigint; dp?: number }) {
  const text = `${signedPct(wad, dp)}%`;
  const s = shownSign(text);
  return (
    <span className={`num ${tone(s)}`}>
      <span aria-hidden="true">{glyph(s)}</span>
      {text}
    </span>
  );
}

/** The simple annual equivalent of an hourly rate, labelled as such (06 §6.5). */
export function Annual({ wad }: { wad: bigint }) {
  return (
    <span className={styles.annual}>
      <strong>{signedPct(simpleAnnual(wad), 2)}%</strong>
      simple annual (× 8,760)
    </span>
  );
}

/** The simple annual equivalent inline, after "per hour": "(+10.02% simple annual, × 8,760)". */
export function AnnualInline({ wad }: { wad: bigint }) {
  return <span className="num"> ({signedPct(simpleAnnual(wad), 2)}% simple annual, × 8,760)</span>;
}

/** An unsigned percentage, e.g. a cap: "±0.04%". */
export const plusMinus = (wad: bigint, dp = 2) => `±${pct(wad, dp)}%`;
