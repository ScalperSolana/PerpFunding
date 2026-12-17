// The network profile (plan/P5.md task 10, 02 §2.6, 05 §5.2).

import { describe, expect, it } from "vitest";

import { bytesAddress } from "../src/bytes.ts";
import {
  DEVNET_GENESIS,
  DEVNET_PROGRAM_ID,
  DEVNET_SOURCE_ACCOUNT,
  DEVNET_SOURCE_PROGRAM,
  MAINNET_GENESIS,
  PERP_ASSET_MAP,
  PHOENIX_PROGRAM,
  USDC_MINT,
} from "../src/constants.ts";
import { NetworkError, acceptsGenesis, defineNetwork, isLoopbackUrl } from "../src/network.ts";

const k = (b: number) => bytesAddress(new Uint8Array(32).fill(b));

const mainnet = {
  name: "mainnet",
  genesisHash: MAINNET_GENESIS,
  programId: k(1),
  sourceProgram: PHOENIX_PROGRAM,
  sourceAccount: PERP_ASSET_MAP,
  phoenixProgram: PHOENIX_PROGRAM,
  usdcMint: USDC_MINT,
};
const devnet = {
  name: "devnet",
  genesisHash: DEVNET_GENESIS,
  programId: k(1),
  sourceProgram: k(2),
  sourceAccount: k(3),
  phoenixProgram: PHOENIX_PROGRAM,
  usdcMint: k(4),
};

describe("defineNetwork", () => {
  it("accepts a mainnet and a devnet profile", () => {
    expect(defineNetwork(mainnet).name).toBe("mainnet");
    expect(defineNetwork(devnet).sourceAccount).toBe(k(3));
  });

  it("refuses a bad address or name", () => {
    expect(() => defineNetwork({ ...devnet, programId: "not-an-address" })).toThrow(NetworkError);
    expect(() => defineNetwork({ ...devnet, name: "testnet" })).toThrow(NetworkError);
    expect(() => defineNetwork({ ...devnet, phoenixProgram: k(9) })).toThrow(NetworkError);
  });

  it("refuses a mainnet profile that is not 05 §5.2's", () => {
    expect(() => defineNetwork({ ...mainnet, genesisHash: DEVNET_GENESIS })).toThrow(NetworkError);
    expect(() => defineNetwork({ ...mainnet, sourceAccount: k(3) })).toThrow(NetworkError);
    expect(() => defineNetwork({ ...mainnet, usdcMint: k(4) })).toThrow(NetworkError);
  });

  it("refuses a devnet profile that reads Phoenix or claims mainnet", () => {
    expect(() => defineNetwork({ ...devnet, genesisHash: MAINNET_GENESIS })).toThrow(NetworkError);
    expect(() => defineNetwork({ ...devnet, sourceAccount: PERP_ASSET_MAP })).toThrow(NetworkError);
    expect(() => defineNetwork({ ...devnet, sourceProgram: PHOENIX_PROGRAM })).toThrow(
      NetworkError,
    );
  });
});

const localnet = { ...devnet, name: "localnet", genesisHash: "" };
const SURFPOOL_GENESIS = k(7);

describe("localnet (Q118)", () => {
  it("is the devnet build with no fixed genesis", () => {
    expect(defineNetwork(localnet).name).toBe("localnet");
    expect(() => defineNetwork({ ...localnet, genesisHash: DEVNET_GENESIS })).toThrow(NetworkError);
    expect(() => defineNetwork({ ...localnet, sourceAccount: PERP_ASSET_MAP })).toThrow(
      NetworkError,
    );
  });

  it("accepts a cluster only on a loopback RPC, and never mainnet or devnet", () => {
    const n = defineNetwork(localnet);
    expect(acceptsGenesis(n, SURFPOOL_GENESIS, "http://127.0.0.1:8899")).toBe(true);
    expect(acceptsGenesis(n, SURFPOOL_GENESIS, "http://localhost:8899")).toBe(true);
    expect(acceptsGenesis(n, SURFPOOL_GENESIS, "http://[::1]:8899")).toBe(true);
    expect(acceptsGenesis(n, SURFPOOL_GENESIS, "https://rpc.example.com")).toBe(false);
    expect(acceptsGenesis(n, SURFPOOL_GENESIS, "http://127.0.0.1.example.com")).toBe(false);
    expect(acceptsGenesis(n, MAINNET_GENESIS, "http://127.0.0.1:8899")).toBe(false);
    expect(acceptsGenesis(n, DEVNET_GENESIS, "http://127.0.0.1:8899")).toBe(false);
  });

  it("leaves mainnet and devnet to their own hash, wherever the RPC is", () => {
    const d = defineNetwork(devnet);
    expect(acceptsGenesis(d, DEVNET_GENESIS, "https://rpc.example.com")).toBe(true);
    expect(acceptsGenesis(d, SURFPOOL_GENESIS, "http://127.0.0.1:8899")).toBe(false);
    expect(isLoopbackUrl("not a url")).toBe(false);
  });
});

describe("the devnet deployment's addresses (05 §5.2, Q131 (a))", () => {
  // Public edition: the check against the program's Rust source (its devnet-ids build) is in the
  // private repository.
  it("make a valid devnet network", () => {
    const n = defineNetwork({
      ...devnet,
      programId: DEVNET_PROGRAM_ID,
      sourceProgram: DEVNET_SOURCE_PROGRAM,
      sourceAccount: DEVNET_SOURCE_ACCOUNT,
    });
    expect(n.programId).toBe(DEVNET_PROGRAM_ID);
  });
});
