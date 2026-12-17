/**
 * The user's tolerances (06 §6.5 "Tolerances"), in one module (Q124, proposed 2026-12-10 and
 * implemented pending the founders' confirmation). Every client reads its defaults from here.
 */

/** The rate tolerance: `1e12` WAD (0.0001%/h, the default half-spread). Bounds `limit_rate` on
 * an open and `f_unwind` in a close's `min_payout`. */
export const DEFAULT_RATE_TOLERANCE = 10n ** 12n;

/** The amount tolerance: 10 bps. Bounds `min_shares` on a deposit and `min_amount` on a
 * withdrawal. */
export const DEFAULT_AMOUNT_TOLERANCE_BPS = 10n;
