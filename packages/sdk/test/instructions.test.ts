// Account lists of the builders against 09 §9.2 (spec 0.4.0). The golden vectors of client.json
// (plan/P5.md task 3) pin the same lists byte for byte once they exist.

import { AccountRole, type Instruction } from "@solana/kit";
import { describe, expect, it } from "vitest";

import {
  TAG,
  TOKEN_PROGRAM,
  bytesAddress,
  claimPosition,
  closePosition,
  liquidatePosition,
  settlePosition,
  type MarketAccounts,
} from "../src/index.ts";

const key = (b: number) => bytesAddress(new Uint8Array(32).fill(b));
const M: MarketAccounts = {
  programId: key(200),
  config: key(1),
  market: key(2),
  sourceAccount: key(3),
  phoenixMarket: key(4),
  lpVault: key(5),
  feeVault: key(6),
  marginVault: key(7),
  protocolVault: key(8),
};
const { READONLY: R, WRITABLE: W, READONLY_SIGNER: S, WRITABLE_SIGNER: SW } = AccountRole;
const list = (ix: Instruction) => ix.accounts!.map((a) => [a.address, a.role]);

describe("instruction account lists (09 §9.2)", () => {
  it("liquidate_position: 10 accounts with the fee vault (R4-03)", () => {
    const ix = liquidatePosition(M, {
      liquidator: key(10),
      position: key(11),
      liquidatorUsdc: key(12),
    });
    expect(ix.data).toEqual(Uint8Array.of(TAG.liquidatePosition));
    expect(list(ix)).toEqual([
      [key(10), S],
      [M.market, W],
      [M.sourceAccount, R],
      [M.phoenixMarket, R],
      [key(11), W],
      [key(12), W],
      [M.marginVault, W],
      [M.lpVault, W],
      [M.feeVault, W],
      [TOKEN_PROGRAM, R],
    ]);
  });

  it("settle_position: 9 accounts with the fee vault (R4-03)", () => {
    const ix = settlePosition(M, { signer: key(10), position: key(11) });
    expect(ix.data).toEqual(Uint8Array.of(TAG.settlePosition));
    expect(list(ix)).toEqual([
      [key(10), S],
      [M.market, W],
      [M.sourceAccount, R],
      [M.phoenixMarket, R],
      [key(11), W],
      [M.marginVault, W],
      [M.lpVault, W],
      [M.feeVault, W],
      [TOKEN_PROGRAM, R],
    ]);
  });

  it("claim_position: 9 accounts with the LP and fee vaults (pay-down, spec 0.4.0)", () => {
    const ix = claimPosition(M, {
      signer: key(10),
      position: key(11),
      owner: key(12),
      ownerUsdc: key(13),
    });
    expect(ix.data).toEqual(Uint8Array.of(TAG.claimPosition));
    expect(list(ix)).toEqual([
      [key(10), S],
      [M.market, W],
      [key(11), W],
      [key(12), W],
      [key(13), W],
      [M.marginVault, W],
      [M.lpVault, W],
      [M.feeVault, W],
      [TOKEN_PROGRAM, R],
    ]);
  });

  it("close_position: arguments max_pending u8 and min_payout u64", () => {
    const ix = closePosition(M, {
      owner: key(10),
      position: key(11),
      ownerUsdc: key(12),
      maxPending: 3,
      minPayout: 258n,
    });
    expect(ix.data).toEqual(Uint8Array.of(TAG.closePosition, 3, 2, 1, 0, 0, 0, 0, 0, 0));
    expect(list(ix)[0]).toEqual([key(10), SW]);
    expect(ix.accounts).toHaveLength(11);
  });
});
