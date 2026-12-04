// One-off, manual probe: do CoinMarketCap's REST API and MCP server share one rate-limit bucket, and what does each
// kind of call cost in credits? Run it ONCE with `bun run probe:limits -- --yes`. Never run it in CI.
//
// It reads the key's own usage counters from GET /v1/key/info (which costs 0 credits) before and after each phase,
// then interleaves REST and MCP calls at a fixed pace and stops at the first HTTP 429 or after 60 calls. It prints
// counts and credit deltas only: never the key, a header or a response body.
const KEY = process.env.CMC_PRO_API_KEY;
if (process.env.CI) {
  console.error("Refusing to run in CI.");
  process.exit(2);
}
if (!process.argv.includes("--yes")) {
  console.error("This spends a small amount of the key's credits and may trip a rate limit. Re-run with --yes to confirm.");
  process.exit(2);
}
if (!KEY) {
  console.error("CMC_PRO_API_KEY is not set.");
  process.exit(2);
}

const REST = "https://pro-api.coinmarketcap.com";
const MCP = "https://mcp.coinmarketcap.com/mcp";
const MAX_CALLS = 60;
const PACE_MS = 330; // about 3 calls a second
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Usage {
  minuteMade: number;
  monthCredits: number;
  dayCredits: number;
  ratePerMinute: number;
  monthlyLimit: number;
}

async function usage(): Promise<Usage> {
  const res = await fetch(`${REST}/v1/key/info`, { headers: { "X-CMC_PRO_API_KEY": KEY as string, accept: "application/json" } });
  if (!res.ok) throw new Error(`key/info answered HTTP ${res.status}`);
  const body = (await res.json()) as { data: { plan: { rate_limit_minute: number; credit_limit_monthly: number }; usage: { current_minute: { requests_made: number }; current_day: { credits_used: number }; current_month: { credits_used: number } } } };
  return {
    minuteMade: body.data.usage.current_minute.requests_made,
    monthCredits: body.data.usage.current_month.credits_used,
    dayCredits: body.data.usage.current_day.credits_used,
    ratePerMinute: body.data.plan.rate_limit_minute,
    monthlyLimit: body.data.plan.credit_limit_monthly,
  };
}

async function restCall(id: number): Promise<number> {
  const res = await fetch(`${REST}/v2/cryptocurrency/quotes/latest?id=${id}`, { headers: { "X-CMC_PRO_API_KEY": KEY as string, accept: "application/json" } });
  await res.arrayBuffer();
  return res.status;
}

const mcpHeaders = { "content-type": "application/json", accept: "application/json, text/event-stream", "X-CMC-MCP-API-KEY": KEY as string };
let rpcId = 1;
async function mcpPost(body: Record<string, unknown>): Promise<number> {
  const res = await fetch(MCP, { method: "POST", headers: mcpHeaders, body: JSON.stringify({ jsonrpc: "2.0", ...(body.method === "notifications/initialized" ? {} : { id: rpcId++ }), ...body }), redirect: "manual" });
  await res.arrayBuffer();
  return res.status;
}
async function mcpQuote(id: number): Promise<number> {
  return mcpPost({ method: "tools/call", params: { name: "get_crypto_quotes_latest", arguments: { id: String(id) } } });
}

const settle = async () => sleep(2_500); // the counters lag a moment behind the calls

async function main(): Promise<void> {
  await mcpPost({ method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "probe", version: "1" } } });
  await mcpPost({ method: "notifications/initialized" });

  const start = await usage();
  console.log(`plan: ${start.ratePerMinute} requests/min, ${start.monthlyLimit} credits/month`);
  const idle = await usage();
  console.log(`key/info itself: +${idle.minuteMade - start.minuteMade} request(s), +${idle.monthCredits - start.monthCredits} credits per call`);

  // Phase A: 5 REST calls on their own.
  const a0 = await usage();
  for (let i = 1; i <= 5; i += 1) await restCall(i);
  await settle();
  const a1 = await usage();
  const aRequests = a1.minuteMade - a0.minuteMade - 1; // minus the key/info call that took the second reading
  console.log(`5 REST calls: +${aRequests} requests on the key, +${a1.monthCredits - a0.monthCredits} credits (${((a1.monthCredits - a0.monthCredits) / 5).toFixed(2)} per call)`);

  // Phase B: 5 MCP calls on their own.
  const b0 = await usage();
  for (let i = 1; i <= 5; i += 1) await mcpQuote(i);
  await settle();
  const b1 = await usage();
  const bRequests = b1.minuteMade - b0.minuteMade - 1;
  console.log(`5 MCP tools/call: +${bRequests} requests on the key, +${b1.monthCredits - b0.monthCredits} credits (${((b1.monthCredits - b0.monthCredits) / 5).toFixed(2)} per call)`);
  console.log(bRequests >= 5 ? "=> MCP calls ARE counted in the same per-minute counter as REST." : bRequests === 0 ? "=> MCP calls are NOT counted in the REST per-minute counter." : "=> MCP calls are partly counted; see the numbers above.");

  // Phase C: interleave 2 MCP : 1 REST, about 3 calls a second, until the first 429 or 60 calls.
  const c0 = await usage();
  let made = 0;
  let mcpCalls = 0;
  let restCalls = 0;
  let first429: string | null = null;
  for (let i = 0; i < MAX_CALLS; i += 1) {
    const kind = i % 3 === 2 ? "REST" : "MCP";
    const id = 10 + i;
    const status = kind === "REST" ? await restCall(id) : await mcpQuote(id);
    made += 1;
    if (kind === "REST") restCalls += 1;
    else mcpCalls += 1;
    if (status === 429) {
      first429 = `${kind} call number ${made} (after ${mcpCalls} MCP and ${restCalls} REST)`;
      break;
    }
    await sleep(PACE_MS);
  }
  await settle();
  const c1 = await usage();
  console.log(`interleaved: ${made} calls (${mcpCalls} MCP, ${restCalls} REST) in the same minute, first 429: ${first429 ?? "none"}`);
  console.log(`interleaved: +${c1.minuteMade - c0.minuteMade - 1} requests on the key, +${c1.monthCredits - c0.monthCredits} credits (${((c1.monthCredits - c0.monthCredits) / made).toFixed(2)} per call on average)`);
  console.log(`credits this month: ${start.monthCredits} -> ${c1.monthCredits}`);
}

main().catch((error: unknown) => {
  console.error(`probe failed: ${error instanceof Error ? error.name : "unknown error"}`);
  process.exit(1);
});
