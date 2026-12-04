import "server-only";
import { z } from "zod";

const PRIVATE_KEY_MESSAGE = "must be a 0x-prefixed 32-byte hex private key";
const privateKey = z.string().regex(/^0x[0-9a-fA-F]{64}$/, PRIVATE_KEY_MESSAGE);
const nonEmpty = z.string().min(1, "must not be empty");
const httpUrl = z.string().url("must be a valid URL");

const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    // Required at runtime: the relayer cannot attest without these.
    CMC_PRO_API_KEY: nonEmpty,
    RELAYER_PRIVATE_KEY: privateKey,
    BASE_SEPOLIA_RPC_URL: httpUrl,
    // Public (browser) RPC key: separate, origin-allowlisted and low-rate. Optional; the shared public endpoint is the fallback.
    NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL: httpUrl.optional(),
    NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: nonEmpty.optional(),
    // Deploy-time only; never needed by the running app.
    BASESCAN_API_KEY: nonEmpty.optional(),
    DEPLOYER_PRIVATE_KEY: privateKey.optional(),
    // Required in production (serverless cold starts reset in-memory caps).
    UPSTASH_REDIS_REST_URL: httpUrl.optional(),
    UPSTASH_REDIS_REST_TOKEN: nonEmpty.optional(),
    // Live stream transport: `auto` uses the CMC WebSocket where the host can hold a socket and falls back to
    // cached polling otherwise; `poll` and `ws` force one. `VERCEL` is set by Vercel itself and selects polling.
    // How many reverse proxies sit in front of the app and append to x-forwarded-for. 0 ignores that header.
    TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    // Agent audits one IP may run per hour (each audit makes several MCP calls against the shared CoinMarketCap plan).
    AGENT_AUDITS_PER_HOUR: z.coerce.number().int().min(1).max(1000).default(10),
    // One budget for every outbound CoinMarketCap call (REST and MCP: the probe in scripts/probe-limits.ts showed both
    // count against the same per-minute counter and cost 1 credit per call). Defaults are 80% of the Startup plan
    // measured on 2026-12-02 (600 requests per minute, 450,000 credits per month). They depend on the plan: for the
    // earlier Basic key (50 per minute, 15,000 credits) use 40, and 12,000 / 15,000.
    CMC_MAX_CALLS_PER_MIN: z.coerce.number().int().min(1).max(600).default(480),
    CMC_AGENT_SHARE: z.coerce.number().min(0).max(1).default(0.4),
    CMC_MONTHLY_CREDIT_SOFT_CAP: z.coerce.number().int().min(0).default(360_000),
    CMC_MONTHLY_CREDIT_HARD_CAP: z.coerce.number().int().min(0).default(450_000),
    STREAM_MODE: z.enum(["auto", "ws", "poll"]).default("auto"),
    // Test harness only: lets a production build run its end-to-end suite with in-memory counters. Never set in a deployment.
    AEGIS_E2E_VOLATILE_STORES: z.string().optional(),
    VERCEL: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL !== undefined && env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL === env.BASE_SEPOLIA_RPC_URL) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL"], message: "must be a separate key from BASE_SEPOLIA_RPC_URL: this one is shipped to every browser" });
    }
    if (env.CMC_MONTHLY_CREDIT_SOFT_CAP > env.CMC_MONTHLY_CREDIT_HARD_CAP) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["CMC_MONTHLY_CREDIT_SOFT_CAP"], message: "must not exceed CMC_MONTHLY_CREDIT_HARD_CAP" });
    }
    const hasUrl = env.UPSTASH_REDIS_REST_URL !== undefined;
    const hasToken = env.UPSTASH_REDIS_REST_TOKEN !== undefined;
    if (hasUrl !== hasToken) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasUrl ? "UPSTASH_REDIS_REST_TOKEN" : "UPSTASH_REDIS_REST_URL"],
        message: "must be set together with its Upstash counterpart",
      });
    }
    if (env.NODE_ENV === "production" && !(hasUrl && hasToken) && env.AEGIS_E2E_VOLATILE_STORES !== "1") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["UPSTASH_REDIS_REST_URL"],
        message: "Upstash Redis is required in production",
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Treats empty strings (as in a copied .env.example) as unset. */
function readRawEnv(source: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const raw: Record<string, string | undefined> = {};
  for (const name of Object.keys(serverEnvSchema.shape)) {
    const value = source[name];
    raw[name] = value === undefined || value === "" ? undefined : value;
  }
  return raw;
}

/**
 * Validates server env from `source`. Throws an Error naming every invalid
 * variable and the reason, never its value.
 */
export function parseServerEnv(source: NodeJS.ProcessEnv): ServerEnv {
  const raw = readRawEnv(source);
  const result = serverEnvSchema.safeParse(raw);
  if (result.success) return result.data;
  const lines = result.error.issues.map((issue) => {
    const name = issue.path.join(".");
    const missing = issue.code === "invalid_type" && raw[name] === undefined;
    return `  - ${name}: ${missing ? "is required but not set" : issue.message}`;
  });
  throw new Error(
    `Invalid server environment. Fix these variables (see .env.example):\n${lines.join("\n")}`,
  );
}

let cached: ServerEnv | undefined;

/** Lazily validated server env; the first access throws on misconfiguration. */
export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
