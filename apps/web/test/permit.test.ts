import {
  MARKET_FLAG,
  PERMIT_BIT,
  PHOENIX_PROGRAM,
  defineNetwork,
  marketAccounts,
  permitAddress,
  type Market,
} from "@funding/sdk";
import type { Address } from "@solana/kit";
import { describe, expect, it } from "vitest";
import { marketGates } from "../lib/marketGate";
import {
  INVITE_ONLY,
  buildDeposit,
  buildOpen,
  gateBits,
  permitWait,
  quoteBits,
  type PermitRead,
} from "../lib/permit";

const G = 1_796_929_200n;
const market = (permissioned: number, over: Partial<Market> = {}) =>
  ({
    status: "Live",
    flags: 0,
    genesisBoundary: G,
    lastK: 30,
    openPositions: 2,
    ...over,
    params: { warmupPrints: 24, permissioned },
  }) as unknown as Market;
const fresh = G + 3600n * 30n + 60n;
const late = G + 3600n * 31n + 60n;
const cfg = { flags: 0 };

describe("invite-only in the enable matrix (06 §6.5)", () => {
  it("disables Open and Deposit on a permissioned market for a wallet with no permit", () => {
    const g = marketGates(market(1), cfg, fresh, null);
    expect(g.open).toBe(INVITE_ONLY);
    expect(g.deposit).toBe(INVITE_ONLY);
  });
  it("leaves Withdraw, Close, Remove and Add margin, and the banner, to the market's state", () => {
    const g = marketGates(market(1), cfg, fresh, null);
    expect([g.withdraw, g.close, g.removeMargin, g.addMargin, g.banner]).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(marketGates(market(1), cfg, late, null).close).toBe("held");
  });
  it("needs the trader bit to open and the LP bit to deposit", () => {
    const lpOnly = marketGates(market(1), cfg, fresh, PERMIT_BIT.lp);
    expect(lpOnly.open).toBe(INVITE_ONLY);
    expect(lpOnly.deposit).toBeNull();
    const traderOnly = marketGates(market(1), cfg, fresh, PERMIT_BIT.trader);
    expect(traderOnly.open).toBeNull();
    expect(traderOnly.deposit).toBe(INVITE_ONLY);
    const both = marketGates(market(1), cfg, fresh, PERMIT_BIT.lp | PERMIT_BIT.trader);
    expect([both.open, both.deposit]).toEqual([null, null]);
  });
  it("does not apply on a market that is not permissioned", () => {
    const g = marketGates(market(0), cfg, fresh, null);
    expect([g.open, g.deposit]).toEqual([null, null]);
  });
  it("gives the market state's reason first, as the program checks the permit after it", () => {
    expect(marketGates(market(1), cfg, late, null).open).toMatch(/not landed/);
    expect(
      marketGates(market(1, { flags: MARKET_FLAG.opensPaused }), cfg, fresh, null).open,
    ).toMatch(/paused/);
    expect(
      marketGates(market(1, { flags: MARKET_FLAG.opensPaused }), cfg, fresh, null).deposit,
    ).toBe(INVITE_ONLY);
  });
  it("is not applied before the permit is read", () => {
    const g = marketGates(market(1), cfg, fresh);
    expect([g.open, g.deposit]).toEqual([null, null]);
  });
});

const A = "4w1XqfqKjV1sVotEqr5UL7n5TRhVMg49wnLYqoG3qxY5" as Address;
const read = (r: Partial<PermitRead>): PermitRead => ({
  needed: true,
  permit: undefined,
  failed: false,
  ...r,
});

describe("the permit as read", () => {
  it("is given to the gate and the quotes only once read", () => {
    expect(gateBits(read({}))).toBeUndefined();
    expect(gateBits(read({ permit: { address: A, bits: null } }))).toBeNull();
    expect(gateBits(read({ permit: { address: A, bits: 2 } }))).toBe(2);
    expect(gateBits(read({ needed: false, permit: { address: A, bits: 2 } }))).toBeUndefined();
    expect(quoteBits(read({ permit: { address: A, bits: null } }))).toEqual({});
    expect(quoteBits(read({ permit: { address: A, bits: 3 } }))).toEqual({ permit: 3 });
  });
  it("holds Open and Deposit until the first read, and says so when the read fails", () => {
    expect(permitWait(read({}), "open")).toBe("reading");
    expect(permitWait(read({ failed: true }), "deposit")).toMatch(/Deposit is off/);
    expect(permitWait(read({ permit: { address: A, bits: null } }), "open")).toBeNull();
    expect(permitWait(read({ needed: false }), "open")).toBeNull();
  });
});

const network = defineNetwork({
  name: "localnet",
  genesisHash: "",
  programId: A,
  sourceProgram: "8zhSbXkjbvqtSM68DrS39EwjruSLS2Bp3EYtUXG5jaXy",
  sourceAccount: "AykeunbGq1DfNpWwFwob2u3sdiGxPqPA19UFMP78rFL2",
  phoenixProgram: PHOENIX_PROGRAM,
  usdcMint: "EPjFWdd5AufqSSqeM2qJxdyBP3TZmD3iK1j3rKcG6Fv8",
});
const marketAddr = "So11111111111111111111111111111111111111112" as Address;
const owner = "Vote111111111111111111111111111111111111111" as Address;
const accounts = await marketAccounts(network, marketAddr, marketAddr);
const permit = await permitAddress(network.programId, marketAddr, owner);
const open = (m: Market, exists: boolean | null) =>
  buildOpen(accounts, m, exists === null ? null : { address: permit, exists }, {
    owner,
    ownerUsdc: owner,
    side: 1,
    notional: 1_000_000_000n,
    expiryBoundary: G + 86_400n * 30n,
    margin: 20_000_000n,
    limitRate: 0n,
    maxFee: 500_000n,
    expectedK: 30,
    nonce: 7n,
  });
const deposit = (m: Market, exists: boolean | null) =>
  buildDeposit(accounts, m, exists === null ? null : { address: permit, exists }, {
    owner,
    ownerUsdc: owner,
    amount: 10_000_000n,
    minShares: 1n,
  });
// Without the permit: open_position has 13 accounts, deposit_liquidity 11 (09 §9.2).
const cases = [
  { name: "open_position", build: open, base: 13 },
  { name: "deposit_liquidity", build: deposit, base: 11 },
];

describe("the open and deposit builders' trailing [permit] (09 §9.2)", () => {
  for (const c of cases) {
    it(`${c.name}: passes the permit last on a permissioned market when it exists`, async () => {
      const accs = (await c.build(market(1), true)).accounts ?? [];
      expect(accs).toHaveLength(c.base + 1);
      expect(accs.at(-1)!.address).toBe(permit);
    });
    it(`${c.name}: passes no permit when the account does not exist`, async () => {
      const accs = (await c.build(market(1), false)).accounts ?? [];
      expect(accs).toHaveLength(c.base);
      expect(accs.map((a) => a.address)).not.toContain(permit);
      expect(((await c.build(market(1), null)).accounts ?? []).length).toBe(c.base);
    });
    it(`${c.name}: passes no permit on a market that is not permissioned`, async () => {
      const accs = (await c.build(market(0), true)).accounts ?? [];
      expect(accs).toHaveLength(c.base);
      expect(accs.map((a) => a.address)).not.toContain(permit);
    });
  }
});
