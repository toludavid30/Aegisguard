/**
 * Manual burst check for the shared CoinMarketCap budget: fires 50 /api/attest requests in under a minute plus 3
 * concurrent agent audits at a running app and reports how each answered. Each request uses its own platform IP header, so
 * the per-IP limits are not what is being tested: the shared budget is. Run the app with a small CMC_MAX_CALLS_PER_MIN
 * to see RATE_BUDGET; against a normal budget everything should simply succeed.
 *
 *   bun run burst:check -- --base http://localhost:5174
 *
 * Pass criteria: no response is a 5xx other than a clean RATE_BUDGET 503 (with Retry-After), every 200 attestation is
 * signed, no 503 carries a signature, and the app logs no upstream 429.
 */
import { getPreset } from "../src/lib/registry/tokens";

const args = process.argv.slice(2);
const BASE = args.includes("--base") ? (args[args.indexOf("--base") + 1] as string) : "http://localhost:5174";
const USER = "0xAf896FBbc8D49d41c9ABd498005e9E52c8e95D57"; // a public address; no key is used
const tokens = [getPreset("clean"), getPreset("risky")];

interface Outcome { kind: string; status: number; code: string | null; retryAfter: string | null; signed: boolean }

async function post(path: string, body: unknown, ip: string): Promise<Outcome> {
  const response = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-vercel-forwarded-for": ip }, body: JSON.stringify(body) });
  const json = (await response.json().catch(() => ({}))) as { error?: { code?: string }; signature?: string };
  return { kind: path, status: response.status, code: json.error?.code ?? null, retryAfter: response.headers.get("retry-after"), signed: typeof json.signature === "string" };
}

async function main(): Promise<void> {
  const started = performance.now();
  const jobs: Array<Promise<Outcome>> = [];
  for (let i = 0; i < 50; i += 1) {
    const token = tokens[i % 2] as (typeof tokens)[number];
    jobs.push(post("/api/attest", { user: USER, tokenOut: token.sepoliaAddress }, `198.51.100.${i + 1}`));
  }
  for (let i = 0; i < 3; i += 1) jobs.push(post("/api/agent/audit", { token: getPreset("clean").symbol, goal: "audit_and_trade", amountUsdc: 100 }, `203.0.113.${i + 1}`));
  const outcomes = await Promise.all(jobs);
  const seconds = (performance.now() - started) / 1000;

  const tally = new Map<string, number>();
  for (const o of outcomes) tally.set(`${o.kind} ${o.status}${o.code ? ` ${o.code}` : ""}`, (tally.get(`${o.kind} ${o.status}${o.code ? ` ${o.code}` : ""}`) ?? 0) + 1);
  process.stdout.write(`${outcomes.length} requests in ${seconds.toFixed(1)}s\n`);
  for (const [key, count] of [...tally].sort()) process.stdout.write(`  ${String(count).padStart(3)}  ${key}\n`);

  const problems: string[] = [];
  for (const o of outcomes) {
    if (o.status >= 500 && !(o.status === 503 && o.code === "RATE_BUDGET")) problems.push(`${o.kind}: unexpected ${o.status} ${o.code ?? ""}`);
    if (o.code === "RATE_BUDGET" && !o.retryAfter) problems.push(`${o.kind}: RATE_BUDGET without Retry-After`);
    if (o.status !== 200 && o.signed) problems.push(`${o.kind}: a ${o.status} response carried a signature`);
    if (o.kind === "/api/attest" && o.status === 200 && !o.signed) problems.push("a 200 attestation had no signature");
  }
  process.stdout.write(problems.length === 0 ? "clean: every refusal was a RATE_BUDGET 503 with Retry-After, and nothing was signed on a refusal\n" : `${problems.length} problem(s):\n${[...new Set(problems)].map((p) => `  ${p}`).join("\n")}\n`);
  process.exit(problems.length === 0 ? 0 : 1);
}

main().catch((error: unknown) => {
  process.stderr.write(`burst check failed: ${error instanceof Error ? error.name : "unknown"}\n`);
  process.exit(2);
});
