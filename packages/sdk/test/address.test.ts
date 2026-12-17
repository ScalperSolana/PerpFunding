// PDAs (09 §9.1): each address re-derived by hand from its seeds with sha256, at the bump the
// SDK found, and checked off the curve. The golden vectors pin them against the Rust crate.

import { createHash } from "node:crypto";

import { getProgramDerivedAddress, isOffCurveAddress, type Address } from "@solana/kit";
import { describe, expect, it } from "vitest";

import {
  associatedTokenAddress,
  configAddress,
  lpAddress,
  marketAddress,
  permitAddress,
  positionAddress,
  vaultAddress,
} from "../src/address.ts";
import { addressBytes, bytesAddress } from "../src/bytes.ts";
import { ASSOCIATED_TOKEN_PROGRAM, TOKEN_PROGRAM, VaultKind } from "../src/constants.ts";

const k = (b: number) => bytesAddress(new Uint8Array(32).fill(b));
const PROGRAM = k(7);
const MARKET = k(8);
const OWNER = k(9);
const t = (s: string) => Buffer.from(s, "utf8");

/** sha256(seeds ‖ bump ‖ program ‖ "ProgramDerivedAddress"), the runtime's create_program_address. */
async function byHand(program: Address, seeds: Uint8Array[]): Promise<Address> {
  const [, bump] = await getProgramDerivedAddress({ programAddress: program, seeds });
  const h = createHash("sha256");
  for (const s of seeds) h.update(s);
  h.update(Uint8Array.of(bump));
  h.update(addressBytes(program));
  h.update(t("ProgramDerivedAddress"));
  const a = bytesAddress(new Uint8Array(h.digest()));
  expect(isOffCurveAddress(a)).toBe(true);
  return a;
}

const le = (v: bigint, n: number) => {
  const b = Buffer.alloc(n);
  if (n === 4) b.writeUInt32LE(Number(v));
  else b.writeBigUInt64LE(v);
  return b;
};

describe("addresses", () => {
  it("config, market, vaults", async () => {
    expect(await configAddress(PROGRAM)).toBe(await byHand(PROGRAM, [t("config")]));
    for (const id of [0, 1, 4_294_967_295]) {
      expect(await marketAddress(PROGRAM, id)).toBe(
        await byHand(PROGRAM, [t("market"), le(BigInt(id), 4)]),
      );
    }
    for (const kind of Object.values(VaultKind)) {
      expect(await vaultAddress(PROGRAM, MARKET, kind)).toBe(
        await byHand(PROGRAM, [t("vault"), addressBytes(MARKET), Uint8Array.of(kind)]),
      );
    }
  });

  it("positions with nonces 0, 1 and u64::MAX, LP and permit", async () => {
    for (const nonce of [0n, 1n, 2n ** 64n - 1n]) {
      expect(await positionAddress(PROGRAM, MARKET, OWNER, nonce)).toBe(
        await byHand(PROGRAM, [
          t("position"),
          addressBytes(MARKET),
          addressBytes(OWNER),
          le(nonce, 8),
        ]),
      );
    }
    expect(await lpAddress(PROGRAM, MARKET, OWNER)).toBe(
      await byHand(PROGRAM, [t("lp"), addressBytes(MARKET), addressBytes(OWNER)]),
    );
    expect(await permitAddress(PROGRAM, MARKET, OWNER)).toBe(
      await byHand(PROGRAM, [t("permit"), addressBytes(MARKET), addressBytes(OWNER)]),
    );
  });

  it("associated token account", async () => {
    const mint = k(10);
    expect(await associatedTokenAddress(OWNER, mint)).toBe(
      await byHand(ASSOCIATED_TOKEN_PROGRAM, [
        addressBytes(OWNER),
        addressBytes(TOKEN_PROGRAM),
        addressBytes(mint),
      ]),
    );
  });
});
