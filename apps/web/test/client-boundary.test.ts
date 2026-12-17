import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

// A server component that imports a non-component value from a "use client" module receives a
// client reference, not the value. The root layout once did this with the theme script: its
// <head> then waited on client chunks, and when they arrived after hydration had started React
// failed with #418 on the landing page.

const root = new URL("../", import.meta.url);
const isClient = (src: string) => /^\s*["']use client["']/.test(src);
/** PascalCase such as `ThemeToggle`; not a constant such as `THEME_SCRIPT`. */
const isComponentName = (n: string) => /^[A-Z][A-Za-z0-9]*$/.test(n) && /[a-z]/.test(n);

function serverFiles(dir: URL): URL[] {
  return readdirSync(dir).flatMap((name) => {
    const u = new URL(name, dir);
    if (statSync(u).isDirectory()) return serverFiles(new URL(`${name}/`, dir));
    if (!/\.tsx?$/.test(name)) return [];
    return isClient(readFileSync(u, "utf8")) ? [] : [u];
  });
}

function resolve(spec: string): URL | null {
  if (!spec.startsWith("@/")) return null;
  for (const ext of [".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const u = new URL(spec.slice(2) + ext, root);
    if (existsSync(u)) return u;
  }
  return null;
}

describe("server components and client modules", () => {
  it("import only components from a 'use client' module", () => {
    const bad: string[] = [];
    for (const file of serverFiles(new URL("app/", root))) {
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/import\s+(?!type\b)\{([^}]*)\}\s+from\s+"([^"]+)"/g)) {
        const target = resolve(m[2]!);
        if (!target || !isClient(readFileSync(target, "utf8"))) continue;
        for (const raw of m[1]!.split(",")) {
          const name = raw.trim().replace(/^type\s+/, "");
          if (!name || raw.trim().startsWith("type ")) continue;
          if (!isComponentName(name)) bad.push(`${file.pathname}: ${name} from ${m[2]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
