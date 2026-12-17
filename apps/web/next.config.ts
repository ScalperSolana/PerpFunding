import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const here = path.dirname(fileURLToPath(import.meta.url));

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The workspace packages ship TypeScript sources.
  transpilePackages: ["@funding/feed-client", "@funding/quant", "@funding/sdk"],
  // A self-contained server (`.next/standalone`) so a host runs the app without building it.
  output: "standalone",
  // Trace files from the workspace root, where pnpm keeps the dependencies.
  outputFileTracingRoot: path.join(here, "../.."),
};

export default config;
