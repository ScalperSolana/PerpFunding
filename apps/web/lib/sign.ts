/**
 * The sign a figure shows, read from its text after rounding: a value that rounds to zero
 * ("0.0000") is neutral, with no glyph and no up or down colour, whatever the sign of the exact
 * value (research/p6-redesign.md §4 "Colour").
 */
export type ShownSign = -1 | 0 | 1;

export function shownSign(text: string): ShownSign {
  if (!/[1-9]/.test(text)) return 0;
  return text.startsWith("−") || text.startsWith("-") ? -1 : 1;
}

export const glyph = (s: ShownSign) => (s > 0 ? "▲ " : s < 0 ? "▼ " : "");
export const tone = (s: ShownSign) => (s > 0 ? "up" : s < 0 ? "down" : "");
