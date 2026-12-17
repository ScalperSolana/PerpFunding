/**
 * Loads `crates/funding-math-wasm` in Node (the indexer, the API, the keeper, the tests) from
 * the workspace's build output (`cargo build -p funding-math-wasm --target
 * wasm32-unknown-unknown --release`). Public edition: the crate is private, so pass the path of
 * the live site's module (`pnpm --filter @funding/web wasm:live` saves it in
 * `apps/web/public/`). Not exported from the package's index, so the browser bundle does not
 * pull in `node:fs`.
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { FundingWasm } from "./wasm.ts";

/** Where the workspace's cargo build writes the module. */
export const WASM_PATH = fileURLToPath(
  new URL("../../../target/wasm32-unknown-unknown/release/funding_math_wasm.wasm", import.meta.url),
);

/** Reads and instantiates the module at `path` (default: the workspace's build output). */
export async function loadFundingWasm(path: string = WASM_PATH): Promise<FundingWasm> {
  return FundingWasm.load(await readFile(path));
}
