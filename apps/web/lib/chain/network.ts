import {
  DEVNET_GENESIS,
  DEVNET_PROGRAM_ID,
  DEVNET_SOURCE_ACCOUNT,
  DEVNET_SOURCE_PROGRAM,
  PHOENIX_PROGRAM,
  defineNetwork,
  type Network,
} from "@funding/sdk";

/**
 * The network the app trades on (plan/P6-live.md §1), from the build's public configuration.
 * Unset means pre-launch: no program, every screen reads Phoenix's API and signing is off (Q49).
 *
 * - `NEXT_PUBLIC_FUNDING_NETWORK`: `localnet` or `devnet` (mainnet is P7, not built here).
 * - `NEXT_PUBLIC_FUNDING_PROGRAM_ID`, `NEXT_PUBLIC_FUNDING_SOURCE_PROGRAM`,
 *   `NEXT_PUBLIC_FUNDING_SOURCE_ACCOUNT`, `NEXT_PUBLIC_FUNDING_USDC_MINT`: the deployment's
 *   addresses (05 §5.2, Q38). Addresses are public; no key or RPC URL is ever configured here.
 *   On devnet the first three default to the founders' devnet deployment (05 §5.2, Q131 (a)); the
 *   mint is always configured.
 */

/** The `devnet` build's localnet addresses (programs/funding: `declare_id!`, `consts.rs`). */
const LOCALNET_DEFAULTS = {
  programId: "4w1XqfqKjV1sVotEqr5UL7n5TRhVMg49wnLYqoG3qxY5",
  sourceProgram: "8zhSbXkjbvqtSM68DrS39EwjruSLS2Bp3EYtUXG5jaXy",
  sourceAccount: "AykeunbGq1DfNpWwFwob2u3sdiGxPqPA19UFMP78rFL2",
} as const;

/** The founders' devnet deployment (05 §5.2), the `devnet-ids` build's addresses (Q131 (a)). */
const DEVNET_DEFAULTS = {
  programId: DEVNET_PROGRAM_ID,
  sourceProgram: DEVNET_SOURCE_PROGRAM,
  sourceAccount: DEVNET_SOURCE_ACCOUNT,
} as const;

export interface NetworkEnv {
  NEXT_PUBLIC_FUNDING_NETWORK?: string | undefined;
  NEXT_PUBLIC_FUNDING_PROGRAM_ID?: string | undefined;
  NEXT_PUBLIC_FUNDING_SOURCE_PROGRAM?: string | undefined;
  NEXT_PUBLIC_FUNDING_SOURCE_ACCOUNT?: string | undefined;
  NEXT_PUBLIC_FUNDING_USDC_MINT?: string | undefined;
}

/** The configured network, or null before launch. Throws on a malformed configuration. */
export function networkFrom(env: NetworkEnv): Network | null {
  const name = env.NEXT_PUBLIC_FUNDING_NETWORK;
  if (!name) return null;
  if (name !== "localnet" && name !== "devnet") {
    throw new Error(`NEXT_PUBLIC_FUNDING_NETWORK: localnet or devnet, got ${name}`);
  }
  const d = name === "localnet" ? LOCALNET_DEFAULTS : DEVNET_DEFAULTS;
  const need = (v: string | undefined, fallback: string | undefined, k: string) => {
    const x = v || fallback;
    if (!x) throw new Error(`${k} is required for ${name}`);
    return x;
  };
  return defineNetwork({
    name,
    genesisHash: name === "devnet" ? DEVNET_GENESIS : "",
    programId: need(
      env.NEXT_PUBLIC_FUNDING_PROGRAM_ID,
      d.programId,
      "NEXT_PUBLIC_FUNDING_PROGRAM_ID",
    ),
    sourceProgram: need(
      env.NEXT_PUBLIC_FUNDING_SOURCE_PROGRAM,
      d.sourceProgram,
      "NEXT_PUBLIC_FUNDING_SOURCE_PROGRAM",
    ),
    sourceAccount: need(
      env.NEXT_PUBLIC_FUNDING_SOURCE_ACCOUNT,
      d.sourceAccount,
      "NEXT_PUBLIC_FUNDING_SOURCE_ACCOUNT",
    ),
    phoenixProgram: PHOENIX_PROGRAM,
    usdcMint: need(env.NEXT_PUBLIC_FUNDING_USDC_MINT, undefined, "NEXT_PUBLIC_FUNDING_USDC_MINT"),
  });
}

/** The build's network. `process.env.NEXT_PUBLIC_*` is inlined by Next at build time. */
export const NETWORK: Network | null = networkFrom({
  NEXT_PUBLIC_FUNDING_NETWORK: process.env.NEXT_PUBLIC_FUNDING_NETWORK,
  NEXT_PUBLIC_FUNDING_PROGRAM_ID: process.env.NEXT_PUBLIC_FUNDING_PROGRAM_ID,
  NEXT_PUBLIC_FUNDING_SOURCE_PROGRAM: process.env.NEXT_PUBLIC_FUNDING_SOURCE_PROGRAM,
  NEXT_PUBLIC_FUNDING_SOURCE_ACCOUNT: process.env.NEXT_PUBLIC_FUNDING_SOURCE_ACCOUNT,
  NEXT_PUBLIC_FUNDING_USDC_MINT: process.env.NEXT_PUBLIC_FUNDING_USDC_MINT,
});

/** The Wallet Standard chain of the network (`solana:localnet`, `solana:devnet`). */
export const chainOf = (n: Network) => `solana:${n.name}` as const;
