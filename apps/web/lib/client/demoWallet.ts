/**
 * The test wallet (Q117, proposed 2026-12-10, implemented pending the founders' confirmation): a
 * throwaway key generated and kept in this browser, offered on localnet and devnet only, and
 * registered through the Wallet Standard so the app signs through one path, the same one an
 * installed wallet uses. Never registered on a mainnet build. The key never leaves the browser.
 *
 * Registration follows the Wallet Standard's protocol (`wallet-standard:register-wallet` and
 * `wallet-standard:app-ready` window events) without a further dependency.
 */

import {
  createKeyPairSignerFromPrivateKeyBytes,
  getAddressEncoder,
  getTransactionDecoder,
  getTransactionEncoder,
  partiallySignTransaction,
  type KeyPairSigner,
} from "@solana/kit";

export const TEST_WALLET_NAME = "PerpFunding test wallet";

const ICON =
  "data:image/svg+xml;base64," +
  (typeof btoa === "function"
    ? btoa(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#d4f26a"/><path d="M7 21h5l3-10 3 13 3-8h4" fill="none" stroke="#0b0d10" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      )
    : "");

const storageKey = (chain: string) => `perpfunding:test-wallet:${chain}`;

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => new Uint8Array(h.match(/../g)!.map((x) => parseInt(x, 16)));

type Listener = (props: { accounts?: readonly unknown[] }) => void;

interface Account {
  readonly address: string;
  readonly publicKey: Uint8Array;
  readonly chains: readonly `${string}:${string}`[];
  readonly features: readonly `${string}:${string}`[];
  readonly label: string;
  readonly icon: `data:image/svg+xml;base64,${string}`;
}

/** The test wallet of one chain (`solana:localnet` or `solana:devnet`). */
export class TestWallet {
  readonly version = "1.0.0" as const;
  readonly name = TEST_WALLET_NAME;
  readonly icon = ICON as `data:image/svg+xml;base64,${string}`;
  readonly chains: readonly `${string}:${string}`[];
  #signer: KeyPairSigner | null = null;
  #account: Account | null = null;
  #listeners = new Set<Listener>();

  constructor(readonly chain: `solana:${string}`) {
    this.chains = [chain];
  }

  get accounts(): readonly Account[] {
    return this.#account ? [this.#account] : [];
  }

  /** The stored seed, if this browser has made one for the chain. */
  hasKey(): boolean {
    return typeof localStorage !== "undefined" && !!localStorage.getItem(storageKey(this.chain));
  }

  /** solana-keygen's format: the 32-byte seed then the 32-byte public key, as a JSON array. */
  exportKey(): string | null {
    const seed = localStorage.getItem(storageKey(this.chain));
    if (!seed || !this.#account) return null;
    return JSON.stringify([...fromHex(seed), ...this.#account.publicKey]);
  }

  /** Deletes the key from this browser. Funds stay on-chain at the address. */
  forget(): void {
    localStorage.removeItem(storageKey(this.chain));
    this.#signer = null;
    this.#account = null;
    this.#emit();
  }

  async #load(create: boolean): Promise<void> {
    let seed = localStorage.getItem(storageKey(this.chain));
    if (!seed || !/^[0-9a-f]{64}$/.test(seed)) {
      if (!create) return;
      seed = toHex(crypto.getRandomValues(new Uint8Array(32)));
      localStorage.setItem(storageKey(this.chain), seed);
    }
    const signer = await createKeyPairSignerFromPrivateKeyBytes(fromHex(seed));
    this.#signer = signer;
    this.#account = Object.freeze({
      address: signer.address,
      publicKey: new Uint8Array(getAddressEncoder().encode(signer.address)),
      chains: this.chains,
      features: ["solana:signTransaction"] as const,
      label: "Test wallet",
      icon: this.icon,
    });
    this.#emit();
  }

  #emit() {
    for (const l of this.#listeners) l({ accounts: this.accounts });
  }

  get features() {
    return {
      "standard:connect": {
        version: "1.0.0",
        connect: async (input?: { silent?: boolean }) => {
          if (!this.#account) await this.#load(!input?.silent);
          return { accounts: this.accounts };
        },
      },
      "standard:disconnect": {
        version: "1.0.0",
        disconnect: async () => {
          this.#account = null;
          this.#signer = null;
          this.#emit();
        },
      },
      "standard:events": {
        version: "1.0.0",
        on: (event: string, listener: Listener) => {
          if (event !== "change") return () => {};
          this.#listeners.add(listener);
          return () => this.#listeners.delete(listener);
        },
      },
      "solana:signTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0] as const,
        signTransaction: async (...inputs: { transaction: Uint8Array; account: Account }[]) => {
          const signer = this.#signer;
          if (!signer) throw new Error("The test wallet is not connected");
          const out = [];
          for (const i of inputs) {
            if (i.account.address !== signer.address) throw new Error("Unknown account");
            const tx = getTransactionDecoder().decode(i.transaction);
            const signed = await partiallySignTransaction([signer.keyPair], tx);
            out.push({ signedTransaction: new Uint8Array(getTransactionEncoder().encode(signed)) });
          }
          return out;
        },
      },
    };
  }
}

const registered = new Map<string, TestWallet>();

/** Registers the chain's test wallet once per page, and returns it. */
export function registerTestWallet(chain: `solana:${string}`): TestWallet {
  const existing = registered.get(chain);
  if (existing) return existing;
  const wallet = new TestWallet(chain);
  registered.set(chain, wallet);
  const callback = ({ register }: { register: (w: unknown) => unknown }) => register(wallet);
  window.dispatchEvent(
    new CustomEvent("wallet-standard:register-wallet", { detail: callback }) as Event,
  );
  window.addEventListener("wallet-standard:app-ready", (e) =>
    callback((e as CustomEvent<{ register: (w: unknown) => unknown }>).detail),
  );
  // Reconnect silently when this browser already holds a key.
  void wallet.features["standard:connect"].connect({ silent: true });
  return wallet;
}
