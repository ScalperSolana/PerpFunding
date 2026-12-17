/**
 * Public edition: only the side type. Position PnL, series aggregates and cover are part of the
 * private pricing model.
 */

/** Long Floating is 1, Short Floating is -1. */
export type Side = 1n | -1n;
