/**
 * Puts the program's maths, compiled to WebAssembly, in `public/` for the browser and writes its
 * sha256 beside it. The module is a build output, never committed (`.gitignore`).
 *
 * Public edition: the Rust source of the module is private, so there is nothing to build here.
 * `pnpm --filter @funding/web wasm:live` downloads the live site's module instead and checks a
 * pinned sha256 (scripts/fetch-wasm-live.ts). With `--optional` (before `dev` and `build`) a
 * missing module is a warning: the app then runs with signing off and says why.
 */

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../../../target/wasm32-unknown-unknown/release/funding_math_wasm.wasm");
const dst = join(here, "../public/funding_math_wasm.wasm");

if (!existsSync(src)) {
  if (existsSync(dst)) {
    const sha = createHash("sha256").update(readFileSync(dst)).digest("hex");
    console.log(`copy-wasm: using public/funding_math_wasm.wasm ${sha}`);
    process.exit(0);
  }
  const msg =
    "copy-wasm: no maths module (pnpm --filter @funding/web wasm:live downloads the live site's)";
  if (process.argv.includes("--optional")) {
    console.warn(`${msg}; signing will be off`);
    process.exit(0);
  }
  console.error(msg);
  process.exit(1);
}
copyFileSync(src, dst);
const sha = createHash("sha256").update(readFileSync(dst)).digest("hex");
writeFileSync(`${dst}.sha256`, `${sha}  funding_math_wasm.wasm\n`);
console.log(`copy-wasm: public/funding_math_wasm.wasm ${sha}`);
