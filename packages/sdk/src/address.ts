/**
 * Program-derived addresses (09 §9.1). Seeds: `["config"]`, `["market", asset_id u32 LE]`,
 * `["vault", market, kind u8]`, `["position", market, owner, nonce u64 LE]`,
 * `["lp", market, owner]`, `["permit", market, wallet]`. The program id comes from the
 * network configuration (Q38), never from a constant here.
 */

import { getProgramDerivedAddress, type Address } from "@solana/kit";

import { addressBytes, writeLE } from "./bytes.ts";
import { ASSOCIATED_TOKEN_PROGRAM, TOKEN_PROGRAM, type VaultKind } from "./constants.ts";

const text = (s: string) => new TextEncoder().encode(s);

async function pda(programId: Address, seeds: Uint8Array[]): Promise<Address> {
  const [a] = await getProgramDerivedAddress({ programAddress: programId, seeds });
  return a;
}

export function configAddress(programId: Address): Promise<Address> {
  return pda(programId, [text("config")]);
}

export function marketAddress(programId: Address, assetId: number): Promise<Address> {
  return pda(programId, [text("market"), writeLE(BigInt(assetId), 4, false)]);
}

export function vaultAddress(
  programId: Address,
  market: Address,
  kind: VaultKind,
): Promise<Address> {
  return pda(programId, [text("vault"), addressBytes(market), Uint8Array.of(kind)]);
}

export function positionAddress(
  programId: Address,
  market: Address,
  owner: Address,
  nonce: bigint,
): Promise<Address> {
  return pda(programId, [
    text("position"),
    addressBytes(market),
    addressBytes(owner),
    writeLE(nonce, 8, false),
  ]);
}

export function lpAddress(programId: Address, market: Address, owner: Address): Promise<Address> {
  return pda(programId, [text("lp"), addressBytes(market), addressBytes(owner)]);
}

export function permitAddress(
  programId: Address,
  market: Address,
  wallet: Address,
): Promise<Address> {
  return pda(programId, [text("permit"), addressBytes(market), addressBytes(wallet)]);
}

/** The associated token account of `owner` for `mint` under the legacy SPL Token program. */
export function associatedTokenAddress(owner: Address, mint: Address): Promise<Address> {
  return pda(ASSOCIATED_TOKEN_PROGRAM, [
    addressBytes(owner),
    addressBytes(TOKEN_PROGRAM),
    addressBytes(mint),
  ]);
}
