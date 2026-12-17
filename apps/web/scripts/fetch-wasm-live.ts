/**
 * Opt-in: downloads the program's maths, compiled to WebAssembly, from the live site into
 * `public/`, so a local run can quote and sign against the devnet deployment. The file is already
 * public (every visitor of https://perpfunding.trade downloads it); its Rust source is private.
 *
 *   pnpm --filter @funding/web wasm:live
 *
 * One request. The download must match the sha256 pinned below, or nothing is written. The pin is
 * the live build of 17 Dec 2026 (96,534 bytes); when the live site ships a new build the check
 * fails, and the app runs with signing off until this pin is updated.
 */

import { createHash } from "node:crypto";
import { renameSync, writeFileSync } from "node:fs";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const URL_LIVE = "https://perpfunding.trade/funding_math_wasm.wasm";
const PINNED_SHA256 = "5454ca6d74ab100ef5a798d27be6614c096348d106344ff8530b5d46b1dc2614";
const MAX_BYTES = 1_000_000;

// Some networks answer IPv6 (e.g. NAT64) slower than Node's 250 ms default per address family.
setDefaultAutoSelectFamilyAttemptTimeout(2_000);

const here = dirname(fileURLToPath(import.meta.url));
const dst = join(here, "../public/funding_math_wasm.wasm");

const res = await fetch(URL_LIVE, { signal: AbortSignal.timeout(30_000) });
if (!res.ok) throw new Error(`${URL_LIVE}: HTTP ${res.status}`);
const bytes = new Uint8Array(await res.arrayBuffer());
if (bytes.length > MAX_BYTES) throw new Error(`${URL_LIVE}: ${bytes.length} bytes, too large`);
const sha = createHash("sha256").update(bytes).digest("hex");
if (sha !== PINNED_SHA256) {
  console.error(
    `fetch-wasm-live: sha256 ${sha} is not the pinned ${PINNED_SHA256}. The live site has a ` +
      "new build; nothing was written. Use the live site to trade, or update the pin.",
  );
  process.exit(1);
}
const tmp = `${dst}.download`;
writeFileSync(tmp, bytes);
renameSync(tmp, dst);
writeFileSync(`${dst}.sha256`, `${sha}  funding_math_wasm.wasm\n`);
console.log(`fetch-wasm-live: public/funding_math_wasm.wasm ${sha} (${bytes.length} bytes)`);
