/**
 * Phase 2 exit check: live relayer integration against a running app and Base Sepolia.
 *
 *   bun --conditions=react-server run scripts/integration.ts [--base http://localhost:5173] [--runs 20]
 *
 * For Preset A (clean) and Preset B (risky): GET /api/radar, POST /api/attest, then simulate
 * `executeProtectedSwap` on Sepolia. A must pass; B must revert with the expected custom error. Then measures
 * attestation latency, runs the MCP agent audit (the clean preset must be approved with at least 3 MCP traces, the
 * risky preset must halt because CoinMarketCap's catalog does not list it) and scans every response for secrets.
 * Exits non-zero on any failure.
 * One-time setup (mint, approve, deposit, set the default policy) is sent from the deployer wallet, only when missing.
 */
import { BaseError, ContractFunctionRevertedError, createPublicClient, createWalletClient, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { aegisGuardVaultAbi, mockErc20Abi } from "../src/lib/contracts/abis";
import { baseSepoliaAddresses } from "../src/lib/contracts/addresses";
import { getPreset } from "../src/lib/registry/tokens";
import { findLeaks, percentile, secretValues } from "./integration-lib";

const args = process.argv.slice(2);
const flag = (name: string, fallback: string): string => args[args.indexOf(name) + 1] && args.includes(name) ? (args[args.indexOf(name) + 1] as string) : fallback;
const BASE = flag("--base", "http://localhost:5173");
const RUNS = Number(flag("--runs", "20"));
const P95_TARGET_MS = 1_200;
const SWAP_USDC = 100n * 10n ** 6n;
const DEFAULT_POLICY = {
  maxDevSniperBps: 1_500, maxTop10Bps: 4_500, blockCriticalGoPlus: true, minSafetyScore: 60,
  maxMacroLiq1hUsd: 150_000_000n, minPoolLiquidityUsd: 50_000n, maxSingleSwapUsd: 1_000n * 10n ** 6n,
} as const;

const need = (name: string): string => { const v = process.env[name]; if (!v) throw new Error(`${name} is not set in .env.local`); return v; };
const addr = (name: keyof typeof baseSepoliaAddresses): Address => { const a = baseSepoliaAddresses[name]; if (!a) throw new Error(`${name} not deployed`); return a; };
const secrets = secretValues(process.env);
const bodies: string[] = [];
const failures: string[] = [];
const check = (ok: boolean, label: string, detail = ""): void => { process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  ${detail}` : ""}\n`); if (!ok) failures.push(label); };

type WireAttestation = Record<"user" | "tokenOut" | "devSniperBps" | "top10Bps" | "criticalRiskFlags" | "safetyScore" | "macroLiq1hUsd" | "poolLiquidityUsd" | "issuedAt" | "nonce", string | number>;
interface ApiJson {
  attestation: WireAttestation;
  signature: Hex;
  risk?: { safetyScore: number; flags?: { bitmask: number } };
}

async function api(path: string, init?: RequestInit): Promise<{ status: number; json: ApiJson; ms: number }> {
  for (let attempt = 0; ; attempt += 1) {
    const started = performance.now();
    const response = await fetch(`${BASE}${path}`, init);
    const text = await response.text();
    const ms = performance.now() - started;
    bodies.push(text);
    if (response.status === 429 && attempt < 3) { // wait out the per-IP window; the wait is not part of the latency
      await new Promise((r) => setTimeout(r, (Number(response.headers.get("retry-after")) || 30) * 1000));
      continue;
    }
    return { status: response.status, json: JSON.parse(text) as ApiJson, ms };
  }
}

const account = privateKeyToAccount(need("DEPLOYER_PRIVATE_KEY") as Hex);
const publicClient = createPublicClient({ chain: baseSepolia, transport: http(need("BASE_SEPOLIA_RPC_URL")) });
const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(need("BASE_SEPOLIA_RPC_URL")) });
const vault = addr("AegisGuardVault");
const usdc = addr("mUSDC");

async function send(label: string, request: Parameters<typeof publicClient.simulateContract>[0]): Promise<void> {
  const { request: prepared } = await publicClient.simulateContract(request);
  const hash = await wallet.writeContract(prepared as never);
  await publicClient.waitForTransactionReceipt({ hash });
  process.stdout.write(`setup  ${label}  ${hash}\n`);
}

async function ensureSetup(): Promise<void> {
  const policy = await publicClient.readContract({ address: vault, abi: aegisGuardVaultAbi, functionName: "getPolicy", args: [account.address] });
  if (policy.maxSingleSwapUsd === 0n) await send("setPolicy(default)", { address: vault, abi: aegisGuardVaultAbi, functionName: "setPolicy", args: [DEFAULT_POLICY], account });
  const balance = await publicClient.readContract({ address: vault, abi: aegisGuardVaultAbi, functionName: "balances", args: [account.address, usdc] });
  if (balance < 10n * SWAP_USDC) {
    const top = 20n * SWAP_USDC;
    await send("mint mUSDC", { address: usdc, abi: mockErc20Abi, functionName: "mint", args: [account.address, top], account });
    await send("approve vault", { address: usdc, abi: mockErc20Abi, functionName: "approve", args: [vault, top], account });
    await send("deposit", { address: vault, abi: aegisGuardVaultAbi, functionName: "deposit", args: [usdc, top], account });
  }
}

async function simulate(attestation: WireAttestation, signature: Hex, tokenOut: Address): Promise<{ ok: true } | { ok: false; error: string }> {
  const att = { user: attestation.user as Address, tokenOut: attestation.tokenOut as Address, devSniperBps: Number(attestation.devSniperBps), top10Bps: Number(attestation.top10Bps), criticalRiskFlags: Number(attestation.criticalRiskFlags), safetyScore: Number(attestation.safetyScore), macroLiq1hUsd: BigInt(attestation.macroLiq1hUsd), poolLiquidityUsd: BigInt(attestation.poolLiquidityUsd), issuedAt: BigInt(attestation.issuedAt), nonce: BigInt(attestation.nonce) };
  const params = { tokenIn: usdc, tokenOut, amountIn: SWAP_USDC, minAmountOut: 0n, deadline: BigInt(Math.floor(Date.now() / 1000) + 300) };
  try {
    await publicClient.simulateContract({ address: vault, abi: aegisGuardVaultAbi, functionName: "executeProtectedSwap", args: [params, att, signature], account: account.address });
    return { ok: true };
  } catch (error) {
    const reverted = error instanceof BaseError ? error.walk((e) => e instanceof ContractFunctionRevertedError) : undefined;
    return { ok: false, error: reverted instanceof ContractFunctionRevertedError ? (reverted.data?.errorName ?? "unknown revert") : "call failed" };
  }
}

async function runPreset(kind: "clean" | "risky", expectedRevert: string | null): Promise<void> {
  const token = getPreset(kind);
  const radar = await api(`/api/radar?token=${token.symbol}`);
  check(radar.status === 200, `radar ${token.symbol}`, `score ${radar.json.risk?.safetyScore} flags ${radar.json.risk?.flags?.bitmask}`);
  const att = await api("/api/attest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: account.address, tokenOut: token.sepoliaAddress }) });
  check(att.status === 200, `attest ${token.symbol}`, `${att.ms.toFixed(0)}ms`);
  if (att.status !== 200) return;
  const sim = await simulate(att.json.attestation, att.json.signature, token.sepoliaAddress);
  if (expectedRevert === null) check(sim.ok, `Preset A (${token.symbol}) passes on-chain eligibility`, sim.ok ? "" : sim.error);
  else check(!sim.ok && sim.error === expectedRevert, `Preset B (${token.symbol}) reverts with ${expectedRevert}`, sim.ok ? "unexpectedly passed" : sim.error);
}

interface AuditJson {
  report?: { decision?: string; token?: { symbol?: string }; steps?: Array<{ kind?: string; tools?: string[] }>; swap?: { status?: string } };
  mcp?: { ledger?: { mcpCalls?: number; cacheHits?: number }; callsRemainingThisHour?: number | null };
  inspectorTrace?: Array<{ endpoint?: string; authMode?: string }>;
  error?: { code?: string };
}

/** The MCP agent audit: the clean preset is approved (and says it needs a wallet), the risky preset halts, nothing is signed. */
async function runAgentAudits(): Promise<void> {
  const call = async (token: string): Promise<{ status: number; json: AuditJson }> => {
    for (let attempt = 0; ; attempt += 1) {
      const response = await fetch(`${BASE}/api/agent/audit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, goal: "audit_and_trade", amountUsdc: 100 }) });
      const text = await response.text();
      bodies.push(text);
      if ((response.status === 429 || response.status === 503) && attempt < 2) {
        await new Promise((r) => setTimeout(r, Math.min(60, Number(response.headers.get("retry-after")) || 10) * 1000));
        continue;
      }
      return { status: response.status, json: JSON.parse(text) as AuditJson };
    }
  };
  const clean = getPreset("clean");
  const a = await call(clean.symbol);
  const mcpTraces = (a.json.inspectorTrace ?? []).filter((t) => t.endpoint?.startsWith("mcp:") && t.authMode === "mcp-key").length;
  check(a.status === 200 && a.json.report?.decision === "TRADE", `agent audit ${clean.symbol} approves`, `decision ${a.json.report?.decision} ${a.json.error?.code ?? ""}`);
  check(mcpTraces >= 3, "agent audit leaves at least 3 MCP traces", `${mcpTraces} traces, ${a.json.mcp?.ledger?.mcpCalls ?? "?"} live calls, ${a.json.mcp?.ledger?.cacheHits ?? "?"} cached`);
  check(a.json.report?.swap?.status === "needs-wallet", "the server never makes the swap itself");
  const risky = getPreset("risky");
  const b = await call(risky.symbol);
  check(b.status === 200 && b.json.report?.decision === "HALT" && b.json.report?.swap?.status === "skipped", `agent audit ${risky.symbol} halts with no swap`, `decision ${b.json.report?.decision}`);
}

async function main(): Promise<void> {
  process.stdout.write(`base ${BASE}  user ${account.address}\n`);
  await ensureSetup();
  await runPreset("clean", null);
  await runPreset("risky", "GoPlusRiskBlocked");

  const tokens = [getPreset("clean"), getPreset("risky")];
  const timings: number[] = [];
  for (let i = 0; i < RUNS; i += 1) {
    const token = tokens[i % 2] as (typeof tokens)[number];
    const r = await api("/api/attest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ user: account.address, tokenOut: token.sepoliaAddress }) });
    if (r.status !== 200) failures.push(`attest run ${i} returned ${r.status}`); else timings.push(r.ms);
  }
  const p50 = percentile(timings, 50), p95 = percentile(timings, 95);
  process.stdout.write(`attest latency over ${timings.length} runs: p50 ${p50.toFixed(0)}ms  p95 ${p95.toFixed(0)}ms  max ${Math.max(...timings).toFixed(0)}ms\n`);
  check(p95 <= P95_TARGET_MS, `p95 attestation <= ${P95_TARGET_MS}ms`, `${p95.toFixed(0)}ms`);

  await runAgentAudits();

  const leaks = findLeaks(bodies.join("\n"), secrets);
  check(leaks.length === 0, `no secret in ${bodies.length} responses`, leaks.length ? `LEAK: ${leaks.join(", ")}` : "");
  if (failures.length > 0) { process.stdout.write(`\n${failures.length} check(s) failed\n`); process.exit(1); }
  process.stdout.write("\nall checks passed\n");
}

main().catch((error: unknown) => { process.stderr.write(`integration failed: ${error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, "[url]") : "unknown"}\n`); process.exit(1); });
