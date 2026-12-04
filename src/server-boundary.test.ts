import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
const isCode = (file: string) => /\.(ts|tsx)$/.test(file) && !/\.test\.(ts|tsx)$/.test(file) && !file.includes("__fixtures__");
const rel = (file: string) => relative(SRC, file).replaceAll("\\", "/");
const firstLine = (file: string) => (readFileSync(file, "utf8").split("\n")[0] ?? "").trim();

const allCode = walk(SRC).filter(isCode);
const mustBeServerOnly = allCode.filter((file) => {
  const path = rel(file);
  return path.startsWith("lib/cmc/") || path === "lib/risk/signer.ts" || path.startsWith("app/api/") || (path.startsWith("lib/mcp/") && !["lib/mcp/allowlist.ts", "lib/mcp/parse.ts"].includes(path));
});
const serverOnly = new Set(allCode.filter((file) => /^import "server-only";?$/.test(firstLine(file))).map(rel));

describe("server-only boundary (rules.md section 1.1)", () => {
  it("finds the files the rule names", () => {
    expect(mustBeServerOnly.length).toBeGreaterThan(15);
    expect(rel(join(SRC, "lib/risk/signer.ts"))).toBe("lib/risk/signer.ts");
  });

  it('puts `import "server-only";` on line 1 of every file under lib/cmc, lib/mcp (except the key-free allowlist and parser), risk/signer.ts and app/api', () => {
    const missing = mustBeServerOnly.filter((file) => !/^import "server-only";?$/.test(firstLine(file))).map(rel);
    expect(missing).toEqual([]);
  });

  it("never lets a component, hook or page import a server-only module at runtime", () => {
    const clientSide = allCode.filter((file) => /^(components|hooks)\//.test(rel(file)) || (/^app\//.test(rel(file)) && !rel(file).startsWith("app/api/")));
    const offenders: string[] = [];
    for (const file of clientSide) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/^import\s+(?!type\b)[^;]*?from\s+["']@\/([^"']+)["']/gms)) {
        const target = match[1] as string;
        if ([...serverOnly].some((path) => path === `${target}.ts` || path === `${target}.tsx` || path === `${target}/index.ts`)) offenders.push(`${rel(file)} -> ${target}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps CoinMarketCap URLs and the MCP key header name out of components and hooks", () => {
    const clientSide = allCode.filter((file) => /^(components|hooks)\//.test(rel(file)));
    const offenders = clientSide.filter((file) => /pro-api\.coinmarketcap\.com|mcp\.coinmarketcap\.com|x-cmc-mcp-api-key/i.test(readFileSync(file, "utf8"))).map(rel);
    expect(offenders).toEqual([]);
  });

  it("keeps MCP data out of the signed attestation: no attestation, signer or risk file imports the MCP modules", () => {
    const guarded = allCode.filter((file) => /^lib\/risk\//.test(rel(file)) || rel(file) === "lib/api/attest.ts" || /^app\/api\/attest\//.test(rel(file)));
    expect(guarded.length).toBeGreaterThan(3);
    const offenders = guarded.filter((file) => /@\/lib\/mcp|@\/lib\/agent/.test(readFileSync(file, "utf8"))).map(rel);
    expect(offenders).toEqual([]);
  });
});
