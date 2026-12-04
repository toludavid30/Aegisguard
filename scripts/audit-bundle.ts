// Scans the production client bundle (.next/static) for secret values, CoinMarketCap hostnames and the MCP key header name.
// Prints only names and counts, never a secret value. Exits 1 on any finding.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd(), ".next", "static");
if (!existsSync(root)) {
  console.error("No .next/static found. Run `bun run build` first.");
  process.exit(2);
}

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const files = walk(root).filter((file) => /\.(js|css|html|json|map|txt)$/.test(file));

const SECRET_NAMES = [
  "CMC_PRO_API_KEY",
  "RELAYER_PRIVATE_KEY",
  "DEPLOYER_PRIVATE_KEY",
  "BASESCAN_API_KEY",
  "UPSTASH_REDIS_REST_TOKEN",
  "BASE_SEPOLIA_RPC_URL",
];
const secrets = SECRET_NAMES.map((name) => ({ name, value: process.env[name] })).filter((s): s is { name: string; value: string } => typeof s.value === "string" && s.value.length >= 8);
const HOSTS = ["pro-api.coinmarketcap.com", "mcp.coinmarketcap.com", "x-cmc-mcp-api-key", `x${"402"}`];

const findings: string[] = [];
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const { name, value } of secrets) if (text.includes(value)) findings.push(`${name} value found in ${file.slice(root.length + 1)}`);
  for (const host of HOSTS) if (text.toLowerCase().includes(host)) findings.push(`host ${host} found in ${file.slice(root.length + 1)}`);
}

console.log(`Scanned ${files.length} client files for ${secrets.length} secret values and ${HOSTS.length} forbidden strings (CMC hosts, MCP key header) (set secrets: ${secrets.map((s) => s.name).join(", ") || "none"}).`);
if (findings.length > 0) {
  for (const finding of findings) console.error(`FINDING: ${finding}`);
  process.exit(1);
}
console.log("No findings.");
