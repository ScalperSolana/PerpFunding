import { ERRORS } from "@funding/sdk";
import { describe, expect, it } from "vitest";
import { ALL_CODES, USER_NAMES, explainCode, explainFailure, failingProgram } from "../lib/copy/errors";

describe("error copy (plan/P6-live.md §6)", () => {
  it("explains every code of 09 §9.3 with a sentence", () => {
    for (const c of ALL_CODES) {
      const e = explainCode(c);
      expect(e.name).toBe(ERRORS[c as keyof typeof ERRORS]);
      expect(e.text).toMatch(/^[A-Z].*\.$/);
    }
  });
  it("names only real errors in its table", () => {
    const names = new Set(Object.values(ERRORS) as string[]);
    for (const n of USER_NAMES) expect(names.has(n)).toBe(true);
  });
  it("re-quotes on the three errors 06 §6.5 names", () => {
    expect(explainCode(12).next).toBe("requote");
    expect(explainCode(19).next).toBe("requote");
    expect(explainCode(11).next).toBe("reread");
  });
  it("covers the feed's skip reasons and unknown codes", () => {
    expect(explainCode(46).text).toMatch(/MarkStale/);
    expect(explainCode(999).name).toBe("Custom(999)");
  });

  describe("which program failed", () => {
    const FUNDING = "4w1XqfqKjV1sVotEqr5UL7n5TRhVMg49wnLYqoG3qxY5";
    const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
    const err = { InstructionError: [2, { Custom: 1 }] };
    it("names a Token error reached through the funding program's CPI as the Token's", () => {
      const logs = [
        `Program ${FUNDING} invoke [1]`,
        `Program ${TOKEN} invoke [2]`,
        "Program log: Error: insufficient funds",
        `Program ${TOKEN} failed: custom program error: 0x1`,
        `Program ${FUNDING} failed: custom program error: 0x1`,
      ];
      expect(failingProgram(logs)).toBe(TOKEN);
      const e = explainFailure(FUNDING, err, logs);
      expect(e?.name).toBe("Token:InsufficientFunds");
      expect(e?.text).toMatch(/USDC/);
    });
    it("uses the funding program's copy when the funding program failed", () => {
      const logs = [`Program ${FUNDING} invoke [1]`, `Program ${FUNDING} failed: custom program error: 0xc`];
      expect(explainFailure(FUNDING, { InstructionError: [2, { Custom: 12 }] }, logs)?.next).toBe("requote");
    });
    it("falls back to the failing instruction's program without logs", () => {
      const programs = ["ComputeBudget111111111111111111111111111111", TOKEN, FUNDING];
      expect(explainFailure(FUNDING, err, [], programs)?.name).toBe(explainCode(1).name);
      expect(explainFailure(FUNDING, { InstructionError: [1, { Custom: 1 }] }, [], programs)?.name).toBe(
        "Token:InsufficientFunds",
      );
    });
    it("reads @solana/kit's bigint index and code", () => {
      const logs = [`Program ${FUNDING} failed: custom program error: 0xc`];
      expect(explainFailure(FUNDING, { InstructionError: [1n, { Custom: 12n }] }, logs)?.name).toBe("EpochMismatch");
    });
    it("is null for an error that is not a custom program error", () => {
      expect(explainFailure(FUNDING, { InstructionError: [0, "InvalidAccountData"] }, [])).toBeNull();
    });
  });
});
