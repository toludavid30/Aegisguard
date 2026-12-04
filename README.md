# AegisGuard

A non-custodial, risk-gated trading vault on Base. Live CoinMarketCap holder, security and liquidation data is turned into short-lived EIP-712 attestations that Solidity contracts verify before a swap executes, and that cap what AI agents can spend.

Built with [Arc Studio](https://studio.arc.io)

## Overview

AegisGuard is a safety layer for token swaps, built on CoinMarketCap data. Before a swap goes through, it reads live CoinMarketCap DEX, holder and liquidation data, scores the token, and signs a short-lived attestation. A vault on Base Sepolia refuses any swap that breaks the owner's policy, and the refusal is a real onchain revert. Swaps run on Base Sepolia with mock tokens, so everything is free to try.

- **CohortPulse (token X-Ray).** Who holds the token: top-10 concentration, dev and sniper share, contract and security flags, pool depth, and a 0-100 safety score.
- **CascadeGuard (liquidation shield).** The market-wide liquidation regime (NORMAL, ELEVATED, CASCADE_HALT) from CoinMarketCap derivatives data, with a shock slider showing how the score and price impact change.
- **AgentGuard (MCP agents with onchain budgets).** An agent audits a token over CoinMarketCap's MCP server (five allowlisted read-only tools), then may swap only inside a budget the owner granted and can revoke.
- **The vault.** `AegisGuardVault`, `CMCRiskVerifier` and `AgentBudgetGuard` enforce the policy, the attestation and the agent budget onchain.


## Architecture Diagram

```mermaid
flowchart LR
  subgraph L1["Layer 1: CoinMarketCap data (server only)"]
    REST["REST: DEX holders, security, pools, pair quotes, derivatives liquidations"]
    WS["WebSocket stream (when the host allows it)"]
    MCP["MCP server: 5 allowlisted read-only tools"]
  end
  BUDGET{{"Shared call budget<br/>(REST + MCP, one key)"}}
  subgraph L2["Layer 2: Next.js API routes"]
    RADAR["/api/radar, /api/regime, /api/stream"]
    ATTEST["/api/attest<br/>EIP-712 risk attestation, 60 s"]
    AUDIT["/api/agent/audit<br/>ordered MCP steps + call ledger"]
  end
  subgraph L3["Layer 3: Browser (Next.js UI)"]
    UI["/radar  /swap  /agent<br/>API Inspector"]
    WALLET["Wallet or in-browser agent key"]
  end
  subgraph L4["Layer 4: Base Sepolia"]
    VER["CMCRiskVerifier"]
    VAULT["AegisGuardVault<br/>policy + swap"]
    GUARD["AgentBudgetGuard<br/>agent budgets"]
  end
  REST --> BUDGET
  MCP --> BUDGET
  WS --> BUDGET
  BUDGET --> RADAR
  BUDGET --> ATTEST
  BUDGET --> AUDIT
  RADAR --> UI
  AUDIT --> UI
  UI --> ATTEST
  ATTEST -- "signed attestation" --> WALLET
  WALLET -- "swap + attestation" --> VAULT
  WALLET -- "agent swap" --> GUARD
  GUARD --> VAULT
  VAULT -- "verifies signature" --> VER
```

Data flow: CoinMarketCap data enters only through the server and the shared budget. The browser never sees a key. A swap needs a fresh signed attestation, and the vault checks it, the owner's policy and (for agents) the budget before any token moves. MCP output is advisory: it never reaches the signed attestation.

## Deployed Contracts

| Contract | Network | Address | Basescan |
|----------|---------|---------|----------|
| CMCRiskVerifier | Base Sepolia | `0xbE1a1c02f6373EA63392A6d6E27917F5ea6C4264` | [view](https://sepolia.basescan.org/address/0xbE1a1c02f6373EA63392A6d6E27917F5ea6C4264#code) |
| AegisGuardVault | Base Sepolia | `0x9CE69b014Cb545f87543E2Bb92F8Dd49c70A2062` | [view](https://sepolia.basescan.org/address/0x9CE69b014Cb545f87543E2Bb92F8Dd49c70A2062#code) |
| AgentBudgetGuard | Base Sepolia | `0x1850F2EDe7979909455641565E963516fA8F0684` | [view](https://sepolia.basescan.org/address/0x1850F2EDe7979909455641565E963516fA8F0684#code) |
| MockSwapRouter | Base Sepolia | `0x1205cF589f91929C49634bB7165362BeC97EFbc2` | [view](https://sepolia.basescan.org/address/0x1205cF589f91929C49634bB7165362BeC97EFbc2#code) |
| mUSDC | Base Sepolia | `0x94D46FF90AC87D62F95c432d0f3f7BFA6BB454De` | [view](https://sepolia.basescan.org/address/0x94D46FF90AC87D62F95c432d0f3f7BFA6BB454De#code) |
| mWETH | Base Sepolia | `0x7fADd8646CCfC81C8034CE01F59440884de76196` | [view](https://sepolia.basescan.org/address/0x7fADd8646CCfC81C8034CE01F59440884de76196#code) |
| mDEGEN | Base Sepolia | `0x94D72d05a61F7dB3aFCFD4acf3cCe8cbCDAca8a7` | [view](https://sepolia.basescan.org/address/0x94D72d05a61F7dB3aFCFD4acf3cCe8cbCDAca8a7#code) |

## CMC Endpoints Used

| Endpoint | Method | Auth | TTL | Module | Purpose |
|----------|--------|------|-----|--------|---------|
| `https://mcp.coinmarketcap.com/mcp` | POST / `tools/call` | `X-CMC-MCP-API-KEY` | 30s | `src/lib/mcp/client.ts` | AgentGuard: five allowlisted read-only tools (token search, quotes, global metrics, derivatives, on-chain holder metrics), server-side only |
| `/v1/dex/holders/list` | POST | `X-CMC_PRO_API_KEY` | 20s | `src/lib/cmc/endpoints/holdersList.ts` | Top-100 holder shares and cohort tags (`tag_all`, `tag_dev`, `tag_sniper`) |
| `/v1/dex/holders/tag_count` | GET | `X-CMC_PRO_API_KEY` | 20s | `src/lib/cmc/endpoints/holderTagCount.ts` | Cohort holder counts. Returned HTTP 403 (error 1006) on a lower plan; the schema is doc-derived and not yet verified live |
| `/v1/dex/security/detail` | GET | `X-CMC_PRO_API_KEY` | 60s | `src/lib/cmc/endpoints/securityDetail.ts` | Go+ style contract and trade risk checks, coverage detection |
| `/v4/dex/pairs/quotes/latest` | GET | `X-CMC_PRO_API_KEY` | 15s | `src/lib/cmc/endpoints/pairsQuotes.ts` | Pool price, liquidity and volume (queried by pool address, `aux=holders,security_scan`) |
| `/v1/dex/token/pools` | GET | `X-CMC_PRO_API_KEY` | 20s | `src/lib/cmc/endpoints/tokenPools.ts` | Pool depth in USD per exchange; source of `poolLiquidityUsd` |
| `/v1/dex/token-liquidity/query` | GET | `X-CMC_PRO_API_KEY` | 20s | `src/lib/cmc/endpoints/tokenLiquidity.ts` | Liquidity history. Returned HTTP 400 for every parameter set tried; optional, schema is doc-derived |
| `/v5/derivatives/liquidations/quotes/latest` | GET | `X-CMC_PRO_API_KEY` | 15s | `src/lib/cmc/endpoints/liquidations.ts` | Global 1h/4h/24h CEX liquidations; macro regime input |
| `/v5/derivatives/liquidations/cryptocurrency/list/latest` | GET | `X-CMC_PRO_API_KEY` | 15s | `src/lib/cmc/endpoints/liquidations.ts` | Per-asset liquidations (BTC, ETH, SOL) |

### WebSocket stream and AegisGuard API routes

| Channel / route | Purpose | Notes |
|---|---|---|
| `wss://pro-stream.coinmarketcap.com/v1` `onchain@holders_metrics`, `onchain@liquidity_event` | Live top-10 and dev share changes, LP removal alerts | One upstream socket (limit is 10 slots), registry tokens only. Message shapes are from CMC's WebSocket reference; this key's plan answers `1006`, so the app falls back to polling |
| `GET /api/radar?token=` | X-Ray, security, pool depth, macro regime, safety score, inspector trace | Any required CMC failure is a 503 with diagnostics, never a default |
| `POST /api/attest` | Fresh signed risk attestation (60 second validity) | Per-IP rate limited, never cached |
| `GET /api/regime` | Liquidation regime for the top-bar pill | 15 second cache |
| `POST /api/agent/audit` | MCP-powered agent audit: ordered steps, call ledger, MCP traces | Body is a registry token, a goal and an amount, never a tool name or URL. Per-IP hourly limit (429); an exhausted shared call budget is a 503 `RATE_BUDGET` with `Retry-After` |
| `GET /api/budget` | Shared-budget status for the Inspector (credits low, breaker, calls this minute) | Public counters only |
| `GET /api/stream` | Server-Sent Events: `hello`, `cohort`, `liquidity`, `status` | WebSocket first, cached polling fallback |

## CoinMarketCap API Developer Feedback

- Plan limits (2026-11-28): `/v1/key/info` on the key used for development reported `credit_limit_monthly: 15000` and `rate_limit_minute: 50`, and `holders/tag_count` plus the DEX `new`, `meme` and `trending` lists answered HTTP 403 with error `1006` ("Your API Key subscription plan doesn't support this endpoint"). The hackathon materials describe a larger Startup allowance, so the upgrade is applied per account after DoraHacks registration; a `1006` on a documented endpoint is the quickest way to tell it has not landed.
- `GET /v1/dex/token-liquidity/query` returned HTTP 400 `Parameter error` for every parameter set tried (platform `base`, `Base`, `199`, with and without `interval`, `limit`, `to`, `needLatest`), including CMC's own published example (`platform=ethereum`, USDC, `limit=10`). The docs list no enum for `interval`. Pool depth is taken from `token/pools` instead.
- `GET /v4/dex/pairs/quotes/latest`: `contract_address` is the POOL address. A token address returns HTTP 200, `data: []` and `credit_count: 0`, which looks like success. With `aux=holders,security_scan` both fields still came back `null`.
- `status.error_code` is documented as an integer but arrives as the string `"0"` (and `"1006"`, `"400"`) on these endpoints; the client accepts both.
- Holder `percent` is not bounded by 100: top-10 sums were 105.5% (AERO), 106.9% (REFRAMEWORK) and about 2.56 trillion percent (ZORA) on Base. Any concentration metric must clamp and flag implausible values.
- Holder rows carry `tags` as a JSON object serialised into a string whose flags can be `0` (`{"tag_whale":1,"tag_smart_contract":0}`), so a naive key check mislabels holders. LP pools and protocol contracts (Morpho, Uniswap pools) are tagged `tag_smart_contract` / `tag_lp_contract` and dominate WETH's top 10 (62%).
- `holders/list` with a tag that has no holders returns `data: {}` with no `holders` key rather than an empty array. The response is capped at 100 holders with no documented pagination.
- `security/detail` scans appear to be created on first request: BRETT, AERO, cbBTC, wstETH, DAI, LINK and ZORA all answered `securityLevel: "unknown"` with `securityItems: []` on a first query (HTTP 200, credit charged) and returned a full 16-27 item scan when asked again minutes later. "Unknown" therefore means "not scanned yet", never "safe". A client that must fail closed on missing coverage should warm the scan early and retry once. Some items omit `riskCode` (for example "Balance Manipulation Not Detected"), and common blue chips are flagged `mintable` (DAI, LINK, AERO) or `upgradeable` (wstETH).
- `/v1/dex/search` silently ignores `keyword` and `platformName`; the parameter is `q` (and `platform`). The wrong name returns unrelated global results with HTTP 200.
- Latency from the sandbox, single calls: `holders/list` 590-730 ms (about 85 KB for 100 holders), `security/detail` 180-390 ms, `token/pools` 240-430 ms, `pairs/quotes` 260-570 ms, derivatives liquidations 77-200 ms.
- Liquidation totals are JSON numbers carrying 18 decimal digits (for example `22778165.309220134511860670`), more precision than a double holds; harmless at whole-dollar scale but worth knowing for exact comparisons.
- The WebSocket (`wss://pro-stream.coinmarketcap.com/v1`) accepts the connection and the `X-CMC_PRO_API_KEY` header on a Basic-tier key, then answers the first subscribe with `{"type":"error","code":1006,"msg":"Your API Key subscription plan doesn't support this endpoint."}` and closes with code 1002. The documentation says Startup and above; a clearer close code would help. The overview page also states 0.025 credits per message received, which matters for budgeting a multi-token subscription.
- The `liquidity_event` payload in the WebSocket reference lists `a0`/`a1` and a few other fields without descriptions in the rendered schema page, and the `welcome` message that carries `ping_interval_ms` is not shown in the examples. Both would help implementers.

- MCP (checked live on 2026-12-01): the docs page lists 12 tools, but `tools/list` returns 23, including generic `execute_skill` and `find_skill` runners that this app deliberately does not allow. Names in the docs prose ("Live Quotes") are not tool names; the real ones are `get_crypto_quotes_latest`, `search_cryptos` and so on.
- MCP transport: the server is stateless. `initialize` returns protocol `2025-03-26` and no `Mcp-Session-Id` header, every reply (even a single answer) arrives as `text/event-stream`, and `notifications/initialized` answers 202. A client that waits for a session id will wait forever.
- MCP auth: `initialize` and `tools/list` work with no key or a made-up key. `tools/call` with no key is HTTP 401 with a `WWW-Authenticate: Bearer` header, but a wrong key is HTTP 200 with `isError: true` and an opaque body, indistinguishable from a tool failure. A client cannot tell "bad key" from "no data" by status alone.
- MCP errors: a failing tool (for example a symbol where a numeric id is required) returns HTTP 200 with `isError: true` and a generic `{"error":{"code":500}}` text, while an unknown tool name is a JSON-RPC `-32602` error. A client that only checks the HTTP status treats the first as success.
- MCP schemas: every tool answers with one `text` content block that holds JSON (no `structuredContent`). Inputs are strings even for numbers (`limit: "3"`, comma-separated `id: "1,1027"`). Global and derivatives figures are display strings (`"2.09 T"`, `"+2.13%"`, `"425,140.12"`), so every figure needs a parser that returns NaN on anything unexpected.
- MCP coverage: `search_cryptos` only matches the cryptocurrency catalog, so a DEX-only token such as KOODOG returns `[]` with HTTP 200, and asset tools take CoinMarketCap numeric ids, not contract addresses.
- MCP latency (this sandbox, 2026-12-01): `initialize` about 70 to 300 ms, `tools/list` about 75 to 300 ms, tool calls about 100 to 480 ms (quotes are the slowest, about 15 KB). A full five-tool audit took about 1.3 seconds of tool time. Replies carry no rate-limit or `Retry-After` headers (only CDN headers), and MCP limits are not documented, so the app budgets conservatively on its own.

- Shared bucket (measured 2026-12-02 with `scripts/probe-limits.ts`, 60 interleaved calls, no 429): REST and MCP calls count against the same per-minute counter and each costs 1 credit. 5 MCP `tools/call` raised `current_minute.requests_made` by 5 and the month's credits by 5; `GET /v1/key/info` costs 1 request and 0 credits. `/v2/cryptocurrency/quotes/latest` counted as 2 requests per call while the DEX and derivatives endpoints counted 1, so a request counter is not always one per HTTP call.
- The documented plan limits moved under us: the same key reported 50 requests per minute and 15,000 credits on 2026-11-28 and 600 per minute and 450,000 credits on 2026-12-02 (after the hackathon registration). A key's plan is worth reading from `key/info` at startup instead of hardcoding, and a budget that only says "429" after the fact is a poor fit for a shared key.

## Setup

Prefer a step-by-step walkthrough (run it locally, then deploy to Vercel)? See [`docs/deploy-guide.md`](docs/deploy-guide.md).

Prerequisites: [bun](https://bun.sh), [Foundry](https://book.getfoundry.sh), git.

```bash
git clone --recurse-submodules <repo-url>
cd aegisguard
bun install
cp .env.example .env.local   # fill in values; never commit this file
bun run dev                  # http://localhost:5173
```

Environment variables (see `.env.example`; names only, values stay out of git):

| Variable | Scope | Purpose |
|----------|-------|---------|
| `CMC_PRO_API_KEY` | server | CoinMarketCap Pro API key (REST, and the MCP server through the `X-CMC-MCP-API-KEY` header) |
| `RELAYER_PRIVATE_KEY` | server | Signs EIP-712 risk attestations |
| `BASE_SEPOLIA_RPC_URL` | server | Base Sepolia RPC |
| `RELAYER_ADDRESS` | deploy-time | Public address of the relayer signing key (deploy script only) |
| `BASESCAN_API_KEY` | deploy-time | Contract verification |
| `DEPLOYER_PRIVATE_KEY` | deploy-time | Contract deployment |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | server, required in production | Rate-limit state |
| `CMC_MAX_CALLS_PER_MIN`, `CMC_AGENT_SHARE`, `CMC_MONTHLY_CREDIT_SOFT_CAP`, `CMC_MONTHLY_CREDIT_HARD_CAP` | server, optional | The shared CoinMarketCap budget (see the limits table); defaults are 80% of a 600 per minute, 450,000 credit plan |
| `NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL` | browser, optional | A separate, origin-allowlisted, low-rate RPC key for the browser (public by design; never the private `BASE_SEPOLIA_RPC_URL`). Empty falls back to the shared public endpoint |
| `AGENT_AUDITS_PER_HOUR` | server, optional | Agent audits one IP may run per hour (default `10`). The same `CMC_PRO_API_KEY` authenticates the MCP server |
| `STREAM_MODE` | server, optional | `auto` (default), `ws` or `poll`: how the live stream gets CMC data. `auto` uses the CMC WebSocket where the host can hold a socket and cached polling otherwise |
| `TRUSTED_PROXY_HOPS` | server, optional | Number of reverse proxies in front of the app that append to `x-forwarded-for` (default `0`: the header is ignored). Platform headers from Vercel, Cloudflare, Fly and Netlify are always trusted |
| `AEGIS_E2E_VOLATILE_STORES` | server, test only | Set to `1` only by the end-to-end suite so a production build can run without Upstash. Never set it in a deployment |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | public | WalletConnect |
| `NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL` | public | Browser RPC for Base Sepolia |
| `NEXT_PUBLIC_GITHUB_URL` | public, optional | Repository link on the landing page; hidden when empty |

Scripts: `bun run typecheck`, `lint`, `test`, `build`, `contracts:build`, `contracts:test`, `sync:abis`, `contracts:deploy:sepolia`, `scan:secrets`.

Live integration check (needs the app running, a funded deployer and the Sepolia contracts): `bun run integration`. It requests a radar read and a signed attestation for the clean and the risky preset, simulates the swap on Base Sepolia (clean must pass, risky must revert with a named custom error), measures attestation latency and scans every response for secrets.

Deploying to Base Sepolia: put `DEPLOYER_PRIVATE_KEY`, `RELAYER_ADDRESS`, `BASE_SEPOLIA_RPC_URL` and `BASESCAN_API_KEY` in `.env.local`, fund the deployer with Base Sepolia ETH, then run `bun run contracts:deploy:sepolia` (deploys, wires and verifies on Basescan). Afterwards run `bun run sync:abis` and record the addresses below.

### End-to-end tests

Playwright drives a real Chromium against the production build, with a scripted wallet that signs with a test key and sends real Base Sepolia transactions.

```bash
bun run build
bunx playwright install chromium   # once
bun run test:e2e                   # routes (console, axe, 375/768/1440/2560px), loaded states, and the judge path
```

The judge-path spec needs `DEPLOYER_PRIVATE_KEY` and `BASE_SEPOLIA_RPC_URL` in `.env.local` (a funded test wallet) and skips itself without them. The runner starts the build with `AEGIS_E2E_VOLATILE_STORES=1` so it works without Upstash. The judge path also runs a live MCP agent audit and an agent swap, so it spends a little test ETH and a few of the key's MCP calls.

## CoinMarketCap limits and the shared budget

REST and MCP calls share one budget, because CoinMarketCap meters the key, not the endpoint. The numbers below were read from `GET /v1/key/info` on 2026-12-02 and are the defaults; set the `CMC_*` variables if the plan changes.

| Limit | Value | Where it comes from |
|-------|-------|---------------------|
| Plan | 600 requests per minute, 450,000 credits per month | `GET /v1/key/info` |
| App-wide minute budget (`CMC_MAX_CALLS_PER_MIN`) | 480 (80% of the plan) | one gate for every REST and MCP request, handshake included |
| Agent share (`CMC_AGENT_SHARE`) | 0.4, so at most 192 a minute | MCP audits and the REST read behind them |
| Live feed share | at most 20%, so 96 a minute | polling fallback for the SSE stream |
| Core checks (attest, radar, regime) | up to the whole 480 | they are never starved by the others |
| Credit soft cap (`CMC_MONTHLY_CREDIT_SOFT_CAP`) | 360,000 | past it the agent and the live feed pause |
| Credit hard cap (`CMC_MONTHLY_CREDIT_HARD_CAP`) | 450,000 | past it only cached data is served |
| Cost per call | 1 credit for each REST call and each MCP `tools/call`; `key/info` costs 0 | `scripts/probe-limits.ts`, 2026-12-02 |

When a class is used up, a cache hit is still served; otherwise the route answers HTTP 503 `RATE_BUDGET` with `Retry-After` and signs nothing. An HTTP 429 from CoinMarketCap is retried at most twice (short `Retry-After` or backoff with jitter), then a 30 second circuit breaker stops all calls and the page says "CMC rate limited, retry in Ns". On a Basic key (50 per minute, 15,000 credits) set 40, 0.4, 12000 and 15000, which gives a 16 per minute agent share. Per-IP and per-route limits stay in front of this gate.

## Judge Quick-Start

You need a wallet on Base Sepolia with a little test ETH. Everything below uses mock USDC.

1. **Passing swap (about 1 minute).** Open `/swap`, connect, and use the Quick-Start card. Click **1. Fund and set default policy** (your wallet confirms a mint, an approval, a deposit and a policy), then **2. Run Preset A swap**. The pre-flight checklist shows every check passing and the swap confirms with a Basescan receipt.
2. **Verified Solidity revert (about 30 seconds).** On `/swap` pick **Preset B: High-Risk Sniper Token**. The page blocks it and names the error the vault would return. Switch on **Bypass UI Pre-Check (Test Smart Contract Firewall)** and send: your real signed attestation reaches Base Sepolia, the transaction reverts, and the decoded error appears with the transaction hash.
3. **Agent with a budget and an MCP audit.** On `/agent` generate the test agent (its key stays in your browser), send it gas, grant it a budget, then click **Run AI Agent Audit & Trade**. Turn on **Let the agent ignore its own BLOCK** with the risky preset to see the budget guard and vault refuse it onchain.
4. **Agent MCP audit.** The agent flow above runs the audit: the MCP handshake (initialize, tools/list, tools/call, result) fills in step by step, each reasoning step shows its tool, latency and cache state, and the API Inspector lists every MCP call with an **MCP Key** badge. The risky preset's token is not in CoinMarketCap's catalog, so its audit halts and no swap is attempted.

The API Inspector (top right of every screen) lists each CoinMarketCap call, its status, latency and cache state, with all keys redacted.

## Design Note

This project is testnet-only on purpose: it uses CoinMarketCap's MCP server with the project's existing API key instead of x402 (which needs Base Mainnet USDC), so every judge can run every feature with free test funds.

## Security Model

- **Fail closed.** Missing, partial or implausible CoinMarketCap data never becomes a "safe" default. A token with no security scan, an empty holder list or percentages that do not add up gets the data-unavailable flag and a score of 0, and the vault reverts on-chain. A failed CMC call returns a 503 and signs nothing.
- **Short-lived, single-use proof.** The relayer signs an EIP-712 risk attestation that is valid for 60 seconds and consumed with a per-user nonce read from the chain. It is bound to the user and to the token, so it cannot be replayed, reused by another account, or used to buy a different token. A failed swap does not burn the nonce.
- **The vault is the enforcer.** Every policy check runs in `AegisGuardVault`, not in the page. The Verified Revert demo sends a real transaction that the chain rejects with the vault's own error.
- **Bounded agents.** An agent only spends from a grant the owner created (total, per-swap cap, expiry), the owner's own policy still applies, and the owner can revoke at any time.
- **Secrets stay on the server.** Keys and the CoinMarketCap key are read only by server code, never ship in the browser bundle (checked by `bun run audit:bundle`) and are redacted from every API trace, log and the inspector.
- **MCP is server-side, allowlisted and untrusted.** The browser never reaches the MCP server or its key. One hardcoded URL, no redirects, five read-only tools (everything else is refused before any request), a 4 second timeout, Zod-checked and size-capped results, and a halt (never a swap) on any timeout, error or surprise. MCP numbers never enter the signed attestation.
- **Hardened edge.** Rate limits trust only platform-set client IPs, request bodies are size-capped and must be `application/json`, and every page ships a nonce-based Content-Security-Policy (no `unsafe-eval`, no framing), HSTS and the standard hardening headers.

The full adversarial review, with each finding and its fix, is in [`agents_files/security-review.md`](agents_files/security-review.md).

## Known Limitations

- **Live stream hosting.** Serverless hosts (Vercel) cannot keep an upstream WebSocket, so there `/api/stream` serves the same events from cached REST polling (20 second cadence, no extra credits beyond the cache). Run on a long-lived Node host to use the WebSocket directly.
- **Testnet execution, mainnet data.** Risk is scored on real Base Mainnet tokens; swaps run against mock tokens and a mock router on Base Sepolia. The mock mint is open on-chain, so its per-wallet limit is a browser-side guard only.
- **MCP rate limits.** The agent shares one CoinMarketCap key with the rest of the app (see the limits table above). Audits are limited per IP and capped by the shared budget, so a busy moment returns HTTP 503 `RATE_BUDGET` instead of a swap. The server publishes more tools than its docs list and may change them; the audit halts if an allowlisted tool disappears or changes shape.
- **DEX-only tokens cannot be audited over MCP.** MCP asset tools use CoinMarketCap's cryptocurrency catalog, so a token that only exists on DEXs (like the risky preset) halts the agent at the first step.
- **Top-10 concentration excludes labelled contracts.** CoinMarketCap tags any contract holder as a contract, so a token could place supply in its own contract to be excluded. Both figures and the excluded share are always shown.
- **CoinMarketCap plan.** The key used for development is on the Startup plan: the WebSocket handshake succeeds and `holders/tag_count` is no longer plan-restricted (its live schema is still unverified). Hosts that cannot hold a WebSocket use cached REST polling, and a lower plan falls back to polling and a holder-tag fallback.
- **Owner trust.** The vault owner picks the swap router and the input-token allowlist and there is no pause function by design. Use a multisig and a timelock before any mainnet use.
- **Wallets not covered by the browser tests.** WalletConnect and Coinbase Wallet flows were not exercised here. If one logs a Content-Security-Policy violation, add the origin it names to `src/lib/security/csp.ts`.

## Contributing

- **Commits** follow `<type>(<scope>): <description>` with type one of `feat`, `fix`, `contracts`, `api`, `ui`, `test`, `docs`, `chore` (enforced by commitlint). Example: `contracts(vault): add policy bounds`.
- **Hooks** install on `bun install`. Pre-commit runs `bun run scan:secrets` and lint-staged; a commit containing a private key or a filled secret variable is rejected.
- **Quality gate** before any push to `main`: `cd contracts && forge test --gas-report`, then `bun run typecheck`, `bun run lint`, `bun run test`, `bun run build`. CI runs the same plus gitleaks over full history.
- **Secrets** live only in untracked `.env*` files. Only `NEXT_PUBLIC_` variables reach the browser, and none may be a secret.
