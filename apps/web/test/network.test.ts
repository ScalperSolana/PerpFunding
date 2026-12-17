// The app's network from its build configuration (plan/P6-live.md §1, 05 §5.2, Q131 (a)).

import { DEVNET_PROGRAM_ID, DEVNET_SOURCE_ACCOUNT, DEVNET_SOURCE_PROGRAM } from "@funding/sdk";
import { describe, expect, it } from "vitest";

import { networkFrom } from "@/lib/chain/network";

const MINT = "So11111111111111111111111111111111111111112";

describe("networkFrom", () => {
  it("is null before launch", () => {
    expect(networkFrom({})).toBeNull();
  });

  it("defaults devnet to the founders' devnet deployment", () => {
    const n = networkFrom({
      NEXT_PUBLIC_FUNDING_NETWORK: "devnet",
      NEXT_PUBLIC_FUNDING_USDC_MINT: MINT,
    });
    expect([n?.programId, n?.sourceProgram, n?.sourceAccount]).toEqual([
      DEVNET_PROGRAM_ID,
      DEVNET_SOURCE_PROGRAM,
      DEVNET_SOURCE_ACCOUNT,
    ]);
  });

  it("keeps the localnet on the throwaway ids", () => {
    const n = networkFrom({
      NEXT_PUBLIC_FUNDING_NETWORK: "localnet",
      NEXT_PUBLIC_FUNDING_USDC_MINT: MINT,
    });
    expect(n?.programId).toBe("4w1XqfqKjV1sVotEqr5UL7n5TRhVMg49wnLYqoG3qxY5");
    expect(n?.programId).not.toBe(DEVNET_PROGRAM_ID);
  });

  it("always needs the mint", () => {
    expect(() => networkFrom({ NEXT_PUBLIC_FUNDING_NETWORK: "devnet" })).toThrow(
      /NEXT_PUBLIC_FUNDING_USDC_MINT/,
    );
  });
});
