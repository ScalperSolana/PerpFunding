import { CONFIG_FLAG, MARKET_FLAG, type Market } from "@funding/sdk";
import { describe, expect, it } from "vitest";
import { FROZEN_BANNER, INSOLVENT_BANNER, marketGates } from "../lib/marketGate";

const G = 1_796_929_200n;
const market = (over: Partial<Market> = {}) =>
  ({
    status: "Live",
    flags: 0,
    genesisBoundary: G,
    lastK: 30,
    openPositions: 2,
    params: { warmupPrints: 24 },
    ...over,
  }) as unknown as Market;
const fresh = G + 3600n * 30n + 60n;
const late = G + 3600n * 31n + 60n;
const cfg = { flags: 0 };

describe("enable matrix of 06 §6.5 (task 9)", () => {
  it("enables everything on a Fresh market", () => {
    const g = marketGates(market(), cfg, fresh);
    expect(g.state).toBe("Fresh");
    expect([g.open, g.deposit, g.withdraw, g.close, g.removeMargin, g.banner]).toEqual([null, null, null, null, null, null]);
  });
  it("holds Close and Withdraw and disables Open, Deposit, Remove margin while Late", () => {
    const g = marketGates(market(), cfg, late);
    expect(g.state).toBe("Late");
    expect(g.pending).toBe(1);
    expect([g.close, g.withdraw]).toEqual(["held", "held"]);
    expect(g.open).toMatch(/not landed/);
    expect(g.deposit).toMatch(/not landed/);
    expect(g.removeMargin).toMatch(/not landed/);
    expect(g.addMargin).toBeNull();
  });
  it("on Sync paused holds Close and Withdraw only while prints pend", () => {
    const m = market({ flags: MARKET_FLAG.syncPaused });
    expect(marketGates(m, cfg, fresh).close).toBeNull();
    expect(marketGates(m, cfg, late).close).toBe("held");
    expect(marketGates(m, cfg, fresh).open).toMatch(/paused/);
  });
  it("in Warm-up disables Open with the count and leaves Deposit", () => {
    const g = marketGates(market({ status: "Warmup", lastK: 5 }), cfg, G + 3600n * 5n + 60n);
    expect(g.open).toBe("Opens after warm-up: 5 of 24 prints.");
    expect(g.deposit).toBeNull();
  });
  it("names the scope of an opens or deposits pause", () => {
    expect(marketGates(market({ flags: MARKET_FLAG.opensPaused }), cfg, fresh).open).toMatch(/this market/);
    expect(marketGates(market(), { flags: CONFIG_FLAG.depositsPaused }, fresh).deposit).toMatch(/every market/);
  });
  it("on Insolvent disables Open, Deposit and Withdraw with the banner; Close remains", () => {
    const g = marketGates(market({ flags: MARKET_FLAG.insolvent }), cfg, fresh);
    expect(g.banner).toBe(INSOLVENT_BANNER);
    expect(g.open && g.deposit && g.withdraw).toBeTruthy();
    expect(g.close).toBeNull();
  });
  it("on Frozen leaves only Settle and Claim, and Withdraw once no position is open", () => {
    const g = marketGates(market({ status: "Frozen" }), cfg, late);
    expect(g.banner).toBe(FROZEN_BANNER);
    expect(g.close).toMatch(/settle/);
    expect(g.withdraw).toMatch(/every position/);
    expect(marketGates(market({ status: "Frozen", openPositions: 0 }), cfg, late).withdraw).toBeNull();
  });
});
