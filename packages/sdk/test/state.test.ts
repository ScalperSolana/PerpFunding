// Market states and the feed badge (06 §6.5): one case per row of "Market states", in the
// table's order of precedence, and each badge.

import { describe, expect, it } from "vitest";

import { feedBadge, marketState, type StateMarket } from "../src/state.ts";

const G = 1_800_000_000n; // genesis boundary, a whole hour
const fresh: StateMarket = {
  status: "Live",
  flags: 0,
  genesisBoundary: G,
  lastK: 10,
  pauseSeen: 0,
};
/** 30 minutes into the hour after print 10: pending = 0. */
const NOW = G + 10n * 3600n + 1800n;
/** Two hours later: pending = 2. */
const LATE = NOW + 7200n;
const cfg = { flags: 0 };

const OPENS = 1;
const DEPOSITS = 2;
const SYNC = 4;
const INSOLVENT = 8;

describe("marketState, in the order of 06 §6.5", () => {
  it("Frozen beats every other row", () => {
    const m = { ...fresh, status: "Frozen" as const, flags: INSOLVENT | SYNC };
    expect(marketState(m, cfg, LATE).state).toBe("Frozen");
  });

  it("Insolvent beats Sync paused and Late", () => {
    expect(marketState({ ...fresh, flags: INSOLVENT | SYNC }, cfg, LATE).state).toBe("Insolvent");
  });

  it("Sync paused beats Late", () => {
    expect(marketState({ ...fresh, flags: SYNC }, cfg, LATE).state).toBe("SyncPaused");
  });

  it("Late when pending > 0, even in warm-up", () => {
    expect(marketState(fresh, cfg, LATE).state).toBe("Late");
    expect(marketState({ ...fresh, status: "Warmup" }, cfg, LATE).state).toBe("Late");
  });

  it("Warm-up when nothing is pending", () => {
    expect(marketState({ ...fresh, status: "Warmup" }, cfg, NOW).state).toBe("Warmup");
  });

  it("Fresh otherwise", () => {
    expect(marketState(fresh, cfg, NOW)).toEqual({
      state: "Fresh",
      opensPaused: [],
      depositsPaused: [],
    });
  });

  it("reports opens and deposits paused by the market's flag or the global one", () => {
    expect(marketState({ ...fresh, flags: OPENS }, cfg, NOW)).toEqual({
      state: "Fresh",
      opensPaused: ["market"],
      depositsPaused: [],
    });
    expect(marketState({ ...fresh, flags: DEPOSITS }, { flags: OPENS | DEPOSITS }, NOW)).toEqual({
      state: "Fresh",
      opensPaused: ["global"],
      depositsPaused: ["market", "global"],
    });
  });

  it("the boundary itself: one print pending at the hour, none just before", () => {
    const at = G + 11n * 3600n;
    expect(marketState(fresh, cfg, at - 1n).state).toBe("Fresh");
    expect(marketState(fresh, cfg, at).state).toBe("Late");
  });
});

describe("feedBadge", () => {
  it("Frozen, Paused, Late, Live", () => {
    expect(feedBadge({ ...fresh, status: "Frozen", flags: SYNC }, LATE)).toBe("Frozen");
    expect(feedBadge({ ...fresh, flags: SYNC }, NOW)).toBe("Paused");
    expect(feedBadge({ ...fresh, flags: SYNC }, LATE)).toBe("Paused");
    expect(feedBadge(fresh, LATE)).toBe("Late");
    expect(feedBadge(fresh, NOW)).toBe("Live");
    expect(feedBadge({ ...fresh, flags: INSOLVENT }, NOW)).toBe("Live");
    expect(feedBadge({ ...fresh, status: "Warmup" }, NOW)).toBe("Live");
  });
});
