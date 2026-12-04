// Regex secret scan over the staged diff (or the working tree diff with --all).
// Uses gitleaks in CI; this is the fast local pre-push check (rules.md §2.2).
import { execFileSync } from "node:child_process";

interface Rule {
  name: string;
  pattern: RegExp;
}

const RULES: Rule[] = [
  {
    // Bare 32-byte hex also covers tx hashes and digests, so require a key-like name on the same line.
    name: "32-byte hex private key",
    pattern: /(private|secret|mnemonic|seed|_?key\b|\bpk\b)[^\n]{0,40}0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/i,
  },
  {
    // dotenv-style line (NAME=value) with a non-empty value.
    name: "non-empty secret env assignment",
    pattern:
      /^\s*(export\s+)?(CMC_PRO_API_KEY|RELAYER_PRIVATE_KEY|DEPLOYER_PRIVATE_KEY|BASESCAN_API_KEY|UPSTASH_REDIS_REST_TOKEN)=["']?[^\s"'#]+/,
  },
  { name: "secret behind NEXT_PUBLIC_", pattern: /NEXT_PUBLIC_[A-Z0-9_]*(SECRET|PRIVATE|API_KEY)[A-Z0-9_]*\s*=/ },
  { name: "PEM private key block", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

const SELF = "scripts/scan-secrets.ts";
const args = process.argv.slice(2);
const diffArgs = args.includes("--all") ? ["diff", "HEAD"] : ["diff", "--cached"];
const diff = execFileSync("git", [...diffArgs, "--unified=0", "--no-color"], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});

let file = "";
let findings = 0;
for (const line of diff.split("\n")) {
  if (line.startsWith("+++ b/")) {
    file = line.slice(6);
    continue;
  }
  if (!line.startsWith("+") || line.startsWith("+++") || file === SELF) continue;
  for (const rule of RULES) {
    if (rule.pattern.test(line.slice(1))) {
      findings += 1;
      // Report location and rule only; never echo the matched text.
      process.stderr.write(`scan:secrets: ${rule.name} in ${file}\n`);
    }
  }
}

if (findings > 0) {
  process.stderr.write(`scan:secrets: ${findings} potential secret(s) found. Commit blocked.\n`);
  process.exit(1);
}
process.stdout.write("scan:secrets: clean\n");
