/**
 * The network a deployment runs against (02 §2.6, plan/P5.md task 10). Program ids come from
 * configuration, never hardcoded beyond 05 §5.2 (Q38). `defineNetwork` refuses a profile whose
 * addresses are not addresses, or whose fixed values disagree with the build it names: a
 * mainnet profile carries mainnet's genesis hash and the addresses of 05 §5.2; a devnet profile
 * carries devnet's genesis hash and the mock source (ADR-0007 §3), never Phoenix's.
 *
 * A localnet profile (Q118, proposed 2026-12-10 and implemented pending the founders'
 * confirmation) is the devnet build on a local validator, such as Surfpool. Its genesis hash
 * changes with every start, so it is not fixed: [`acceptsGenesis`] accepts any cluster other than
 * mainnet and devnet, and only on a loopback RPC, as the CLI does (Q78).
 */

import { isAddress, type Address } from "@solana/kit";

import {
  DEVNET_GENESIS,
  MAINNET_GENESIS,
  PERP_ASSET_MAP,
  PHOENIX_PROGRAM,
  USDC_MINT,
} from "./constants.ts";

export interface Network {
  readonly name: "mainnet" | "devnet" | "localnet";
  /** The cluster's genesis hash: a client refuses an RPC that reports another. Empty on
   * localnet, where [`acceptsGenesis`] applies the loopback rule instead. */
  readonly genesisHash: string;
  /** The funding program. */
  readonly programId: Address;
  /** The source program: Phoenix on mainnet, the mock on devnet. */
  readonly sourceProgram: Address;
  /** The source account: the perp asset map on mainnet, the mock account on devnet. */
  readonly sourceAccount: Address;
  /** Phoenix, owner of the Phoenix market accounts (the same on every build). */
  readonly phoenixProgram: Address;
  /** The collateral mint (`Config.usdc_mint`). */
  readonly usdcMint: Address;
}

export interface NetworkInput {
  readonly name: string;
  readonly genesisHash: string;
  readonly programId: string;
  readonly sourceProgram: string;
  readonly sourceAccount: string;
  readonly phoenixProgram: string;
  readonly usdcMint: string;
}

export class NetworkError extends Error {
  override name = "NetworkError";
}

/** Validates `n` and returns it as a [`Network`]. Throws [`NetworkError`]. */
export function defineNetwork(n: NetworkInput): Network {
  if (n.name !== "mainnet" && n.name !== "devnet" && n.name !== "localnet") {
    throw new NetworkError(
      `network name: mainnet, devnet or localnet, got ${JSON.stringify(n.name)}`,
    );
  }
  for (const k of [
    "programId",
    "sourceProgram",
    "sourceAccount",
    "phoenixProgram",
    "usdcMint",
  ] as const) {
    if (!isAddress(n[k])) throw new NetworkError(`${k}: not a base58 address`);
  }
  if (n.name === "localnet") {
    if (n.genesisHash !== "") throw new NetworkError("localnet: genesisHash must be empty");
  } else if (!isAddress(n.genesisHash)) {
    throw new NetworkError("genesisHash: not a base58 hash");
  }
  if (n.phoenixProgram !== PHOENIX_PROGRAM) {
    throw new NetworkError("phoenixProgram: must be Phoenix's program id (05 §5.2)");
  }
  if (n.name === "mainnet") {
    if (n.genesisHash !== MAINNET_GENESIS) throw new NetworkError("mainnet: wrong genesis hash");
    if (n.sourceProgram !== PHOENIX_PROGRAM || n.sourceAccount !== PERP_ASSET_MAP) {
      throw new NetworkError("mainnet: the source must be Phoenix's perp asset map (05 §5.2)");
    }
    if (n.usdcMint !== USDC_MINT)
      throw new NetworkError("mainnet: usdcMint must be USDC (09 §9.1)");
  } else {
    if (n.name === "devnet" && n.genesisHash !== DEVNET_GENESIS) {
      throw new NetworkError("devnet: wrong genesis hash");
    }
    if (n.sourceProgram === PHOENIX_PROGRAM || n.sourceAccount === PERP_ASSET_MAP) {
      throw new NetworkError(`${n.name}: the source is the mock (ADR-0007 §3), not Phoenix`);
    }
  }
  return Object.freeze({
    name: n.name,
    genesisHash: n.genesisHash,
    programId: n.programId as Address,
    sourceProgram: n.sourceProgram as Address,
    sourceAccount: n.sourceAccount as Address,
    phoenixProgram: n.phoenixProgram as Address,
    usdcMint: n.usdcMint as Address,
  });
}

/** Whether `url`'s host is the loopback interface (`localhost`, `127.0.0.1`, `::1`). */
export function isLoopbackUrl(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

/**
 * Whether a client of `network` may use an RPC at `rpcUrl` that reports `genesis`: the
 * network's own hash on mainnet and devnet; on localnet any cluster but mainnet and devnet, and
 * only on a loopback RPC (Q118, as the CLI's Q78).
 */
export function acceptsGenesis(network: Network, genesis: string, rpcUrl: string): boolean {
  if (network.name !== "localnet") return genesis === network.genesisHash;
  return isLoopbackUrl(rpcUrl) && genesis !== MAINNET_GENESIS && genesis !== DEVNET_GENESIS;
}
