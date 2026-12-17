import { signedPct } from "@funding/feed-client";
import { glyph, shownSign, tone } from "@/lib/sign";

/**
 * An hourly rate with its sign carried three ways: the +/− in the text, a glyph, and the up/down
 * colour. Colour is never the only cue; a rate that rounds to zero shows none of them.
 */
export function RateFigure({ wad, className }: { wad: bigint; className?: string | undefined }) {
  const text = `${signedPct(wad, 6)}%`;
  const s = shownSign(text);
  return (
    <span className={`num ${tone(s)} ${className ?? ""}`}>
      <span aria-hidden="true">{glyph(s)}</span>
      {text}
    </span>
  );
}
