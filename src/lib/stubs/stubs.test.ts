import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { STUBBED_OPTIONAL_MODULES } from "./optional-modules";

const SRC = join(process.cwd(), "src");
const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const sources = walk(SRC).filter((file) => /\.(ts|tsx)$/.test(file) && !file.includes("/stubs/"));
// Built from parts so this guard does not itself contain the string it forbids.
const SCOPE = `@x${"402"}/`;
const ANY_SPECIFIER = new RegExp(`["'](${SCOPE.replace("/", "\\/")}[^"']+)["']`, "g");

describe("the optional wallet-SDK stub", () => {
  it("is never imported by AegisGuard code", () => {
    const offenders = sources.filter((file) => /lib\/stubs\/(unavailable|optional-modules)/.test(readFileSync(file, "utf8"))).map((file) => relative(SRC, file));
    expect(offenders).toEqual([]);
  });

  it("is not referenced by AegisGuard code as a package either", () => {
    const offenders = sources.filter((file) => readFileSync(file, "utf8").includes(SCOPE)).map((file) => relative(SRC, file));
    expect(offenders).toEqual([]);
  });

  it("lists exact specifiers only, with no wildcard", () => {
    expect(STUBBED_OPTIONAL_MODULES.length).toBeGreaterThan(0);
    for (const specifier of STUBBED_OPTIONAL_MODULES) {
      expect(specifier.startsWith(SCOPE)).toBe(true);
      expect(specifier).not.toMatch(/[*?]/);
      expect(specifier.endsWith("/")).toBe(false);
    }
  });

  it("covers every optional add-on the installed Coinbase SDK imports, static or dynamic", () => {
    const root = join(process.cwd(), "node_modules/@coinbase/cdp-sdk/_esm");
    if (!existsSync(root)) return; // dependency not installed in this checkout
    const imported = new Set<string>();
    for (const file of walk(root).filter((f) => f.endsWith(".js"))) {
      for (const match of readFileSync(file, "utf8").matchAll(ANY_SPECIFIER)) imported.add(match[1] as string);
    }
    expect([...imported].filter((specifier) => !STUBBED_OPTIONAL_MODULES.includes(specifier))).toEqual([]);
  });
});
