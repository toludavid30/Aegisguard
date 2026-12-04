// Non-blocking report of exports that nothing else in the repository references, and a reminder of how to check
// dependencies. Prints a list and always exits 0: it is a cleanup aid for CI logs, not a gate.
// (knip and ts-prune do not run on this toolchain's TypeScript, so this is a plain text scan.)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOTS = ["src", "e2e", "scripts"];
const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? (name === "node_modules" ? [] : walk(join(dir, name))) : [join(dir, name)]));
const files = ROOTS.flatMap((root) => walk(root)).filter((file) => /\.(ts|tsx)$/.test(file));
const text = new Map(files.map((file) => [file, readFileSync(file, "utf8")] as const));
const GENERATED = new Set(["src/onchain-facts.ts", "src/onchain-money.ts", "src/onchain-wait.ts"]);
const EXPORT = /^export\s+(?:async\s+)?(?:const|function|class|type|interface|enum)\s+([A-Za-z0-9_]+)/gm;

const unused: string[] = [];
for (const [file, source] of text) {
  if (GENERATED.has(file) || /\.test\.tsx?$/.test(file) || /src\/lib\/stubs\//.test(file) || /src\/app\/.*(page|layout|route)\./.test(file) || file.endsWith("middleware.ts")) continue;
  for (const match of source.matchAll(EXPORT)) {
    const name = match[1] as string;
    const pattern = new RegExp(`\\b${name}\\b`);
    const elsewhere = [...text].some(([other, otherSource]) => other !== file && pattern.test(otherSource));
    if (!elsewhere) unused.push(`${file}: ${name}`);
  }
}
console.log(`${unused.length} exports are not referenced by any other file (some are used only inside their own file):`);
for (const line of unused.sort()) console.log(`  ${line}`);
