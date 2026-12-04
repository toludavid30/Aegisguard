# Product Requirements Document (PRD): AegisGuard

## 1. Document Control & Executive Summary

| Field | Value |
|---|---|
| **Product Name** | AegisGuard |
| **Version** | 1.0.0 (Hackathon MVP) |
| **Status** | Approved for Engineering |
| **Target Event** | Build with CMC: API Hackathon Round 2 (DoraHacks) |
| **Submission Deadline** | December 9, 2026 (23:59 UTC) |
| **Primary Track** | Markets and Trading Tools *(Alternate: AI Agents and Automation)* |
| **Target Network** | Base Sepolia (testnet only: every swap and agent budget executes there; CoinMarketCap data is read from Base Mainnet pools) |
| **Tech Stack** | React, TypeScript, Next.js (App Router), Tailwind CSS, `wagmi`, `viem`, CoinMarketCap MCP (streamable HTTP, JSON-RPC), Solidity (Foundry) |

### Executive Summary
**AegisGuard** is a non-custodial, on-chain **Risk-Gated Trading Vault & Pay-Per-Audit Execution Protocol** on Base. It merges three core intelligence modules powered by CoinMarketCap's 2026 API suite into a single cryptographic pre-trade firewall:

1. **CohortPulse (Micro Token X-Ray):** Evaluates real-time DEX holder cohorts (`dev`, `sniper`, `whale`, `smart_money`), Go+ contract security scans, and pool liquidity velocity.
2. **CascadeGuard (Macro Liquidation Shield):** Streams centralized exchange (CEX) derivatives liquidations and compares global market stress against Base DEX pool depth to detect cascade regimes and slippage cliffs.
3. **AgentGuard (MCP Agents + On-Chain Budgets):** Lets an autonomous AI agent audit a token through CoinMarketCap's authenticated MCP server (a fixed allowlist of read-only tools, server-side only, with the project's existing API key) and enforces hard on-chain spending limits on the agent's swaps. MCP data is advisory; the swap still needs the REST-based EIP-712 attestation.

Rather than displaying passive charts that traders ignore under pressure, AegisGuard packages verified CoinMarketCap telemetry into short-lived **EIP-712 Risk Attestations** verified directly inside Solidity smart contracts—cryptographically reverting unsafe swaps and capping rogue agent spend before funds leave the user's vault.

---

## 2. Problem Statement & Target Personas

### Core Problem
On-chain traders and autonomous AI agents operate with a structural blind spot: **DEX smart contracts cannot see off-chain CEX liquidation cascades or indexed holder-cohort concentration.** As a result:
* Retail DEX traders routinely buy into tokens where dev and sniper wallets control high supply percentages or hold hidden Go+ contract exploits.
* DeFi traders and LPs suffer severe slippage when CEX BTC/ETH liquidation waves spill into thin Base DEX pools 30 to 180 seconds later.
* Developers running autonomous AI agents must either embed risky static API keys into agent runtimes or grant uncapped wallet approvals that can drain funds during LLM hallucination loops.

### Target Personas

| Persona | Primary Pain Point | How AegisGuard Solves It |
|---|---|---|
| **Active Base DEX Trader** | Loses capital to stealth rugs, sniper dumps, and sudden liquidation-driven slippage. | Sets persistent on-chain circuit breakers once; `AegisGuardVault` reverts any trade failing live CMC cohort, Go+, or liquidation checks. |
| **AI Agent Developer / Operator** | Needs live market intel for an agent without risking runaway agent spend. | Agents read CoinMarketCap through an allowlisted MCP server while `AgentBudgetGuard` enforces strict on-chain USDC/ETH session caps. |
| **Hackathon Judge / Technical Evaluator** | Must verify within 3 minutes that the app works live, uses CMC APIs deeply, and solves a real problem. | Uses the built-in **API Inspector Drawer** to inspect live CMC JSON responses, executes a passing swap, and witnesses a live Solidity revert on a risky token. |

---

## 3. Goals, Non-Goals & Success Metrics

### Product Goals
* **G1 — Deterministic On-Chain Protection:** Enforce live CoinMarketCap micro-token and macro-liquidation risk thresholds inside Solidity contracts with explicit, verifiable revert reasons.
* **G2 — Full-Stack CMC Primitive Showcase:** Integrate Startup-tier DEX holder cohorts, Go+ security scans, v5 derivatives liquidations, real-time WebSockets, and the authenticated CoinMarketCap MCP server in one cohesive workflow.
* **G3 — Zero-Friction Judge Verification:** Deliver a live deployed web app on Base Sepolia where every feature works end-to-end with zero mocked CMC data and no mainnet funds.

### Explicit Non-Goals (Out of Scope for Dec 9 MVP)
* Multi-chain routing beyond Base Mainnet and Base Sepolia.
* Institutional KYC/AML compliance flows or permissioned RWA token settlement.
* Decentralized multi-node oracle consensus (MVP uses a single verifiable EIP-712 Risk Relayer with documented decentralization path).
* Custodial wallet management or fiat on-ramps.

### Hackathon Rubric Alignment & Success Metrics

| Judging Criterion | Weight | Concrete MVP Target |
|---|---|---|
| **Does it work** | 30% | 100% live CMC data; zero broken UI flows; verified on-chain pass & revert transactions on Base Sepolia; a live MCP agent audit with its trace in the API Inspector. |
| **Usefulness to a real person** | 25% | Sub-2-second token risk audit; measurable prevention of high-sniper/Go+-flagged swaps and runaway agent spend. |
| **Interesting use of the API** | 20% | Chains 4 distinct CMC data layers (DEX Holders/Go+, v5 Derivatives Liquidations, Startup WebSockets, authenticated MCP) into Solidity EIP-712 state transitions. |
| **Code quality & docs** | 15% | Zero client-side API key exposure; $\ge 90\%$ Foundry unit-test coverage on core vault/verifier logic; endpoint manifest + constructive CMC API feedback report in `README.md`. |
| **Presentation** | 10% | Under-90-second video demonstrating Pass Swap, Blocked Revert, and the MCP Agent Audit + `#BuildwithCMC` X post. |

---

## 4. System Architecture & Data Flow

AegisGuard follows a four-layer architecture designed to keep API credentials strictly server-side while keeping fund custody and policy enforcement strictly on-chain.

### Architectural Layers
1. **Frontend Client (React + TypeScript + Next.js):**
   * Wallet connectivity via `wagmi` + `viem` + RainbowKit / Coinbase Smart Wallet.
   * Interactive Risk Radar, Policy Configurator, Protected Swap Terminal, Agent Budget Dashboard, and the **API Inspector Drawer**.
2. **Backend Risk Relayer & MCP Agent Pipeline (Next.js Route Handlers / TypeScript):**
   * **CMC Telemetry Aggregator:** Fetches and normalizes DEX holder cohorts, Go+ security details, v5 derivatives liquidations, and DEX pool depth using `CMC_PRO_API_KEY`.
   * **WebSocket Relay:** Maintains persistent Startup-tier WebSocket subscriptions (`onchain@holders_metrics`, `onchain@liquidity_event`) and pushes updates to connected clients via Server-Sent Events (SSE) or WebSocket fan-out.
   * **EIP-712 Attestation Signer:** Computes deterministic risk metrics, packages them into a typed `RiskAttestation` struct with a 60-second expiry, and signs with `RELAYER_PRIVATE_KEY`.
   * **MCP Client:** A server-only streamable-HTTP JSON-RPC client for `https://mcp.coinmarketcap.com/mcp`, authenticated with the `X-CMC-MCP-API-KEY` header (the same `CMC_PRO_API_KEY`). One hardcoded URL, a constant tool allowlist, a 4s timeout, no redirects, Zod-parsed and size-capped results, and a 30s dedup cache.
3. **On-Chain Execution Layer (Solidity / Foundry on Base):**
   * `CMCRiskVerifier.sol`: Validates EIP-712 signatures, relayer identity, TTL freshness, and nonces.
   * `AegisGuardVault.sol`: Holds user funds and per-user risk policies; enforces attestation bounds prior to DEX router execution.
   * `AgentBudgetGuard.sol`: Manages delegated session allowances, expiry windows, and per-call spend caps for AI agents.
4. **External Integrations:**
   * CoinMarketCap Pro API (Startup Tier) + Pro WebSocket Stream + the CoinMarketCap MCP server.
   * Base DEX Router (Uniswap v2/v3 or Aerodrome Router on Base; deterministic Testnet Swap Router on Base Sepolia).

### End-to-End Protected Execution Flow
1. User deposits test ETH/USDC into `AegisGuardVault` and configures on-chain policy thresholds (e.g., max Dev+Sniper share $\le 15\%$, block critical Go+ flags, halt when 1h global CEX liquidations $\ge \$150\text{M}$).
2. User (or delegated AI agent) initiates a swap for target token `T` and USD amount `A`.
3. Frontend requests a fresh risk attestation from `POST /api/attest`.
4. Backend queries CMC DEX Holders, Go+ Security, DEX Pool Liquidity, and v5 Liquidations, computes risk metrics, and returns the payload plus an EIP-712 signature valid for 60 seconds. MCP data is never part of the signed struct.
5. Frontend calls `AegisGuardVault.executeProtectedSwap(swapParams, attestation, signature)` via `wagmi`.
6. `AegisGuardVault` calls `CMCRiskVerifier.verifyAndConsume(...)`, validates every metric against the user's on-chain policy, and either executes the swap or reverts with a specific custom error.
7. UI logs the complete CMC API payloads, EIP-712 digest, and Basescan transaction hash inside the **API Inspector Drawer**.

---

## 5. Functional Requirements

Priority levels: **P0** (Must ship for MVP), **P1** (High impact, target for MVP), **P2** (Stretch goal).

### Module 1: CohortPulse (Micro Token X-Ray)

| ID | Requirement | Priority | Acceptance Criteria |
|---|---|---|---|
| **FR-1.1** | **Contract Search & Resolution** | P0 | User pastes any Base token address or symbol; app resolves CMC DEX pair, pool address, and metadata within 2 seconds. |
| **FR-1.2** | **Holder Cohort Breakdown** | P0 | Displays percentage ownership and holder counts across `dev`, `sniper`, `whale`, `bot`, `smart_money`, and `Top 10` holders using CMC DEX holder endpoints. |
| **FR-1.3** | **Go+ Security Audit Badges** | P0 | Surfaces critical contract risks (honeypot, mintable, proxy/upgradeable, high buy/sell tax, hidden owner) from CMC security detail endpoints with a clear Pass/Warn/Block status. |
| **FR-1.4** | **Live Cohort & LP Stream** | P1 | Streams real-time holder concentration changes (`t10p`, `devp`) and LP removal alerts via CMC Startup WebSocket with visual toast indicators. |

### Module 2: CascadeGuard (Macro Liquidation Shield)

| ID | Requirement | Priority | Acceptance Criteria |
|---|---|---|---|
| **FR-2.1** | **Global CEX Liquidation Gauge** | P0 | Displays live 1h, 4h, and 24h aggregate CEX derivatives liquidations and top liquidated assets (BTC, ETH, SOL) from CMC v5 liquidation endpoints. |
| **FR-2.2** | **Market Stress Regime Classifier** | P0 | Classifies macro environment into `NORMAL`, `ELEVATED`, or `CASCADE_HALT` based on configurable 1h liquidation thresholds. |
| **FR-2.3** | **DEX Depth & Interactive Shock Simulator** | P1 | Fetches target token pool liquidity and lets users drag a BTC drawdown/liquidation shock slider to preview estimated DEX exit slippage and safety-score degradation before trading. |

### Module 3: AgentGuard (MCP Agents + Agent Budget Guard)

| ID | Requirement | Priority | Acceptance Criteria |
|---|---|---|---|
| **FR-3.1** | **Authenticated MCP Agent Queries** | P0 | An agent audit calls the allowlisted CoinMarketCap MCP tools (token search, latest quotes, global metrics, derivatives, on-chain holder metrics) from the server with the project's API key. Every call returns a sanitized trace with the tool name, arguments, latency and cache state. A timeout, JSON-RPC error, schema mismatch or empty result halts the audit with no swap. |
| **FR-3.2** | **On-Chain Agent Session Budget** | P0 | Users grant an AI agent address a bounded USDC/ETH budget, max single-trade cap, and expiration timestamp stored in `AgentBudgetGuard.sol`, with 1-click revoke. |
| **FR-3.3** | **Simulated Autonomous Agent Runner** | P0 | Provides a built-in "Run AI Agent Audit & Trade" panel where an agent runs a deterministic rule pipeline over MCP data and the REST risk read, displays its ordered reasoning, and attempts execution through `AgentBudgetGuard` + `AegisGuardVault` with a fresh REST-based attestation. |
| **FR-3.4** | **Call Dedup Cache & Call Ledger** | P1 | Caches identical MCP calls for 30s, caps concurrency at 2, limits each IP to a configurable number of audits per hour (default 10), and shows MCP calls made vs. cache hits saved vs. audits remaining. No payment figures appear anywhere. |

### Module 4: Smart Contract Enforcement & Judge Tooling

| ID | Requirement | Priority | Acceptance Criteria |
|---|---|---|---|
| **FR-4.1** | **On-Chain Policy Persistence** | P0 | Users save custom thresholds (`maxDevSniperBps`, `maxTop10Bps`, `blockCriticalGoPlus`, `maxMacroLiq1hUsd`, `maxTxUsd`) directly on-chain in `AegisGuardVault`. |
| **FR-4.2** | **Verified Pass & Revert Demo Presets** | P0 | Provides curated Base token presets ("Clean Blue-Chip Pool" vs. "High-Risk / Stress-Test Token") so judges can reproduce both a passing swap and a live Solidity revert in under 60 seconds. |
| **FR-4.3** | **Built-In API Inspector Drawer** | P0 | Persistent slide-out drawer recording every live CMC endpoint called during the session, HTTP status, latency (ms), auth mode (`Startup Key` vs. `MCP Key`), and sanitized JSON response. |

---

## 6. Quantitative Scoring & Risk Models

All metrics computed off-chain by the Risk Relayer are scaled to deterministic integer basis points ($\text{bps}$, where $10{,}000\text{ bps} = 100\%$) or whole USD integers prior to EIP-712 signing so Solidity can perform exact, gas-efficient comparisons.

### 6.1 Token Safety Score ($S_{\text{token}} \in [0, 100]$)
Computed for UI readability and optional minimum-score gating:

$$S_{\text{token}} = \max\left(0,\; 100 - P_{\text{cohort}} - P_{\text{security}} - P_{\text{liquidity}} - P_{\text{macro}}\right)$$

Where:
* **Cohort Penalty ($P_{\text{cohort}} \in [0, 40]$):**
  $$P_{\text{cohort}} = \min\left(40,\; 1.5 \cdot R_{\text{dev+sniper}} + 0.5 \cdot \max(0,\; R_{\text{top10}} - 25)\right)$$
  where $R_{\text{dev+sniper}}$ and $R_{\text{top10}}$ are percentage shares ($0$ to $100$).
* **Security Penalty ($P_{\text{security}} \in [0, 40]$):** $+40$ if any critical Go+ flag is active (honeypot, unrenounced mint with exploit risk, sell tax $> 10\%$); $+15$ per medium warning.
* **Liquidity Penalty ($P_{\text{liquidity}} \in [0, 20]$):** $+20$ if pool USD liquidity $L_{\text{pool}} < \$50{,}000$; $+10$ if $\$50{,}000 \le L_{\text{pool}} < \$250{,}000$; $+0$ otherwise.
* **Macro Penalty ($P_{\text{macro}} \in [0, 20]$):** $+20$ during `CASCADE_HALT`, $+10$ during `ELEVATED`, $+0$ during `NORMAL`.

### 6.2 Macro Stress Regime Classification
Based on rolling 1-hour global CEX derivatives liquidations ($Q_{1\text{h}}$ in USD):
* **NORMAL:** $Q_{1\text{h}} < \$50{,}000{,}000$
* **ELEVATED:** $\$50{,}000{,}000 \le Q_{1\text{h}} < \$150{,}000{,}000$
* **CASCADE_HALT:** $Q_{1\text{h}} \ge \$150{,}000{,}000$

### 6.3 Constant-Product Stress Slippage Estimate
For trade size $V_{\text{trade}}$ against active pool USD liquidity $L_{\text{pool}}$ and user-selected macro liquidity contraction factor $\delta \in [0, 0.5]$ (representing LP flight during a liquidation cascade):

$$\text{Effective Depth } L_{\text{eff}} = \frac{L_{\text{pool}} \cdot (1 - \delta)}{2}$$

$$\text{Estimated Price Impact (\%)} = \frac{V_{\text{trade}}}{L_{\text{eff}} + V_{\text{trade}}} \times 100$$

---

## 7. CoinMarketCap API & MCP Integration Matrix

All endpoints below are confirmed within the **free hackathon Startup plan** (450,000 credits/month, 600 req/min, 10 concurrent WebSockets), except the MCP server, which is called with the same key and is rate-limited by the key's plan (a free Basic key is about 30 calls/min).

| Module | CMC Endpoint / Stream | Auth Mode | Cache TTL | Purpose |
|---|---|---|---|---|
| **CohortPulse** | `POST /v1/dex/holders/list` | `X-CMC_PRO_API_KEY` | 20s | Top holder list & concentration ratios (`Top 10/50/100`) |
| **CohortPulse** | `GET /v1/dex/holders/tag_count` | `X-CMC_PRO_API_KEY` | 20s | Tagged cohort counts & shares (`dev`, `sniper`, `whale`, `bot`, `smart_money`) |
| **CohortPulse** | `GET /v1/dex/security/detail` | `X-CMC_PRO_API_KEY` | 60s | Go+ contract security flags & tax verification |
| **CohortPulse** | `GET /v4/dex/pairs/quotes/latest?aux=holders,security_scan` | `X-CMC_PRO_API_KEY` | 15s | Live DEX pair pricing bundled with holder & security summaries |
| **CohortPulse** | `wss://pro-stream.coinmarketcap.com/v1` | `X-CMC_PRO_API_KEY` | Live Stream | `onchain@holders_metrics` & `onchain@liquidity_event` real-time push |
| **CascadeGuard** | `GET /v5/derivatives/liquidations/quotes/latest` | `X-CMC_PRO_API_KEY` | 15s | Aggregate 1h/4h/24h global CEX liquidations |
| **CascadeGuard** | `GET /v5/derivatives/liquidations/cryptocurrency/list/latest` | `X-CMC_PRO_API_KEY` | 15s | Asset-level liquidation breakdown (BTC, ETH, SOL, etc.) |
| **CascadeGuard** | `GET /v1/dex/token/pools` & `/v1/dex/token-liquidity/query` | `X-CMC_PRO_API_KEY` | 20s | Base DEX pool depth & liquidity drain velocity |
| **AgentGuard** | `https://mcp.coinmarketcap.com/mcp` (`POST`, `tools/call`) | `X-CMC-MCP-API-KEY` (the project key) | 30s | Agent audit: `search_cryptos`, `get_crypto_quotes_latest`, `get_global_metrics_latest`, `get_global_crypto_derivatives_metrics`, `get_crypto_metrics` |
| **AgentGuard** | `https://mcp.coinmarketcap.com/mcp` (`POST`, `initialize`, `tools/list`) | `X-CMC-MCP-API-KEY` | 5 min (stateless handshake) | Handshake and drift check: every allowlisted tool must still exist |

### Rate-Limit & Credit Hygiene
* Server-side in-memory LRU cache (or Upstash Redis in production) deduplicates concurrent browser requests across all users.
* Maximum expected burn under heavy hackathon judging: $< 5{,}000$ credits/day (less than 4% of the 450,000 monthly Startup allowance).
* WebSocket connection pooling on the backend ensures AegisGuard uses at most 2 of the 10 available Startup WebSocket slots regardless of frontend visitor count.

---

## 8. Smart Contract Specifications & EIP-712 Schema

All contracts target **Solidity `^0.8.24`**, compiled and tested with **Foundry**, utilizing OpenZeppelin's `EIP712`, `ECDSA`, `ReentrancyGuard`, `SafeERC20`, and `Ownable`.

### 8.1 EIP-712 Attestation Payload (`CMCRiskVerifier.sol`)
Domain Separator: `name: "AegisGuard"`, `version: "1"`, `chainId: block.chainid`, `verifyingContract: address(CMCRiskVerifier)`.

~~~solidity
struct RiskAttestation {
    address user;              // Vault owner or delegated agent beneficiary
    address tokenOut;          // Target Base ERC-20 token being evaluated
    uint16  devSniperBps;      // Combined Dev + Sniper holding share (0..10000)
    uint16  top10Bps;          // Top-10 holder concentration (0..10000)
    uint8   criticalRiskFlags; // Bitmask of critical Go+ flags (0 = clean)
    uint8   safetyScore;       // Composite score (0..100)
    uint64  macroLiq1hUsd;     // Global 1h CEX liquidations in whole USD
    uint64  poolLiquidityUsd;  // Target DEX pool depth in whole USD
    uint64  issuedAt;          // Unix timestamp when CMC data was signed
    uint256 nonce;             // Strictly increasing per-user replay nonce
}
~~~

**Verification Invariants:**
* `block.timestamp <= attestation.issuedAt + MAX_ATTESTATION_AGE` where `MAX_ATTESTATION_AGE = 60 seconds`.
* `ECDSA.recover(digest, signature) == trustedRelayer`.
* `attestation.nonce == nonces[attestation.user]++`.
* Emits `RiskAttestationVerified(address indexed user, address indexed tokenOut, uint8 safetyScore, uint64 macroLiq1hUsd, uint256 nonce)`.

### 8.2 Risk-Gated Vault (`AegisGuardVault.sol`)

~~~solidity
struct RiskPolicy {
    uint16 maxDevSniperBps;     // e.g., 1500 (15.00%)
    uint16 maxTop10Bps;         // e.g., 4500 (45.00%)
    bool   blockCriticalGoPlus; // true = revert if criticalRiskFlags > 0
    uint8  minSafetyScore;      // e.g., 60
    uint64 maxMacroLiq1hUsd;    // e.g., 150_000_000 ($150M)
    uint64 minPoolLiquidityUsd; // e.g., 50_000 ($50k)
    uint256 maxSingleSwapUsd;   // Hard USD notional cap per trade
}
~~~

**Core Functions:**
* `deposit(address token, uint256 amount)` / `withdraw(address token, uint256 amount)` — Non-custodial user balance management (`nonReentrant`).
* `setPolicy(RiskPolicy calldata policy)` — Updates caller's on-chain circuit breakers and emits `PolicyUpdated`.
* `executeProtectedSwap(SwapParams calldata params, RiskAttestation calldata att, bytes calldata sig)` — Verifies attestation via `CMCRiskVerifier`, checks every policy field, and reverts with granular custom errors before interacting with the DEX router:
  * `DevSniperThresholdBreached(uint16 actual, uint16 maxAllowed)`
  * `Top10ConcentrationExceeded(uint16 actual, uint16 maxAllowed)`
  * `GoPlusRiskBlocked(uint8 flags)`
  * `SafetyScoreTooLow(uint8 actual, uint8 minRequired)`
  * `MacroCascadeHaltActive(uint64 actualLiq1h, uint64 maxAllowed)`
  * `PoolLiquidityTooThin(uint64 actualPoolUsd, uint64 minRequired)`
  * `AttestationExpired(uint64 issuedAt, uint256 currentTimestamp)`

### 8.3 Agent Session Controller (`AgentBudgetGuard.sol`)

~~~solidity
struct AgentGrant {
    address owner;
    address token;            // e.g., USDC on Base
    uint256 totalBudget;      // Total spend cap across session
    uint256 spentAmount;      // Cumulative spent
    uint256 maxPerTxAmount;   // Single-action ceiling
    uint64  expiresAt;        // Session expiration timestamp
    bool    active;
}
~~~

**Core Functions:**
* `grantAgentBudget(address agent, address token, uint256 totalBudget, uint256 maxPerTxAmount, uint64 durationSec)`
* `revokeAgentBudget(address agent)` — Immediate kill switch for the owner.
* `executeAgentSwap(address owner, SwapParams calldata params, RiskAttestation calldata att, bytes calldata sig)` — Verifies active grant, expiration, per-tx cap, and remaining budget, increments `spentAmount`, and routes through `AegisGuardVault.executeProtectedSwap(...)` so agents obey the exact same CMC risk rules as humans.

---

## 9. User Experience & Core User Flows

### Screen 1: Risk Radar & On-Chain Policy Configurator (`/`)
* **Top Bar:** Wallet connect (Base Sepolia / Base Mainnet indicator), Live Macro Liquidation Status Pill (`NORMAL` / `ELEVATED` / `CASCADE_HALT`), and **API Inspector Drawer** toggle with live call counter.
* **Token X-Ray Card:** Contract search bar + quick-select presets. Displays composite Safety Score dial, stacked horizontal bar of holder cohorts (`Dev`, `Sniper`, `Whale`, `Smart Money`, `Retail`), and Go+ security badge grid.
* **Macro Cascade Panel:** Live 1h/4h/24h CEX liquidation bar chart + interactive BTC Shock & DEX Slippage slider.
* **Policy Editor:** Sliders for user thresholds with a single "Save Policy On-Chain" CTA button.

### Screen 2: Protected Swap Terminal & Live Revert Proof (`/swap`)
* Standard swap card (`USDC` / `ETH` -> Target Token) augmented with a **Live Pre-Flight Checklist** showing each on-chain policy check side-by-side against live CMC telemetry.
* **"Execute Protected Swap" Action:** Requests EIP-712 attestation and submits the Base transaction.
* **Demonstrable Revert Mode:** Includes an optional "Bypass UI Pre-Check (Test Smart Contract Firewall)" toggle so judges can intentionally submit a failing trade against a flagged/high-sniper token and witness the decoded Solidity custom error (`DevSniperThresholdBreached` or `MacroCascadeHaltActive`) directly from the Base RPC node.

### Screen 3: Agent Guardrails & MCP Call Ledger (`/agent`)
* **Budget Card:** Create, view, or revoke an `AgentBudgetGuard` session grant with real-time remaining budget progress bar.
* **Autonomous Agent Sandbox:** Run an agent audit of a preset token. The MCP handshake renders step by step (initialize, tools/list, tools/call, result), the agent's reasoning lists each tool, latency and cache state, and the call ledger shows MCP calls made, calls saved by the cache, and audits remaining this hour.

---

## 10. Non-Functional Requirements

| Category | Requirement |
|---|---|
| **Security & Key Hygiene** | `CMC_PRO_API_KEY` and `RELAYER_PRIVATE_KEY` reside exclusively in server-side `.env` variables (never prefixed with `NEXT_PUBLIC_`). CI check scans repo for leaked secrets prior to push. |
| **Smart Contract Safety** | Strict Checks-Effects-Interactions (CEI) pattern, `ReentrancyGuard` on all fund-moving functions, zero unbounded loops, explicit Solidity custom errors, and Foundry fuzz tests on policy boundaries. |
| **Latency & Performance** | Token X-Ray full hydration $\le 2.0\text{s}$ (p95); EIP-712 attestation generation $\le 1.2\text{s}$ (p95) via parallelized `Promise.all` CMC calls. |
| **Graceful Degradation** | If a specific non-critical CMC endpoint times out or lacks coverage for a brand-new micro-cap pair, the relayer fails **closed** (sets high-risk flag rather than silently passing) and displays an explicit diagnostic banner in the UI and API Inspector. |
| **Transparency & Docs** | `README.md` includes architecture diagram, deployed contract addresses (verified on Basescan), full CMC endpoint table, setup instructions, and a dedicated **CMC API Feedback** section. |

---

## 11. 12-Day Execution Roadmap (Nov 27 – Dec 9, 2026)

| Sprint Window | Days | Key Deliverables | Exit Gate |
|---|---|---|---|
| **Phase 1: Smart Contracts** | Days 1–3 (Nov 27–29) | Implement `CMCRiskVerifier.sol`, `AegisGuardVault.sol`, `AgentBudgetGuard.sol`, and a Base Sepolia MockSwapRouter; write Foundry unit & fuzz tests; deploy and verify on Base Sepolia. | `forge test` passes 100% with $\ge 90\%$ coverage; verified contracts live on Base Sepolia Basescan. |
| **Phase 2: CMC Relayer & MCP** | Days 4–6 (Nov 30–Dec 2) | Build TypeScript CMC Data Adapter (Holders, Go+, v5 Liquidations, Pool Depth), Startup WebSocket relay, LRU cache, EIP-712 `viem` signer, and the server-only MCP client. | Automated integration script returns live signed EIP-712 attestations and a live MCP audit. |
| **Phase 3: Frontend & Integration** | Days 7–9 (Dec 3–5) | Build Next.js + React + Tailwind UI (Risk Radar, Protected Swap Terminal, Agent/MCP Ledger), `wagmi` contract hooks, Recharts visualizations, and the **API Inspector Drawer**. | Full end-to-end user flow works in browser: Policy Save -> Passing Swap -> Verified On-Chain Revert -> MCP Agent Audit. |
| **Phase 4: Polish & Submission** | Days 10–12 (Dec 6–9) | Deploy production URL (Vercel); test edge cases & mobile responsiveness; compile honest CMC API Feedback note; record 90-second demo video; publish DoraHacks submission & `#BuildwithCMC` X post before **Dec 9, 23:59 UTC**. | Live URL, GitHub repo, Basescan links, demo video, and DoraHacks form submitted with $\ge 6$ hours buffer. |

---

## 12. Risks, Mitigations & Submission Checklist

### Key Technical Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **Base Sepolia tokens lack CMC DEX data** (CMC indexes Mainnet pools, not testnets) | High | High | Use an explicit **Canonical Mainnet-to-Testnet Token Registry**: the relayer fetches real, live Base Mainnet CMC data for each asset and binds the attestation to the paired Base Sepolia test token address during testnet judging—documented transparently in the API Inspector. |
| **Stale attestation reverts during slow RPC confirmation** | Medium | Medium | Set `MAX_ATTESTATION_AGE = 60s` (plenty for Base's 2-second block times) and auto-refresh the EIP-712 signature immediately prior to wallet prompt. |
| **MCP rate limits on a shared CoinMarketCap key** | Medium | Medium | A free key allows about 30 calls/min across the whole app. Audits are limited per IP (default 10/hour), calls are capped at 25/min app-wide and 2 in flight, and results are cached for 30s. An exhausted budget returns HTTP 429, never a swap. |
| **MCP tool or schema drift** | Medium | Medium | The server publishes 23 tools today (its docs list about 12) and may rename or reshape them. The client checks `tools/list` for every allowlisted tool, validates every result with Zod, and halts the audit instead of guessing. |
| **Rate-limit spikes from live WebSocket/polling** | Low | Medium | Enforce backend LRU caching (15–60s TTL) and single-upstream WebSocket multiplexing. |

### Pre-Submission DoraHacks Checklist
* [ ] Live deployed HTTPS URL tested in incognito window with zero console errors.
* [ ] Public GitHub repository with `.env.example` and verified zero leaked secrets in git history.
* [ ] Verified Solidity contracts on Base Sepolia Basescan.
* [ ] Explicit **CMC Endpoints Used** table + live response evidence accessible in both `README.md` and the in-app **API Inspector Drawer**.
* [ ] Dedicated **CMC API Developer Feedback** section in `README.md` documenting concrete latency, schema consistency, or MCP DX insights observed during the build.
* [ ] Tight $\le 90$-second demo video showing: (1) Live CMC Cohort & Liquidation Radar, (2) Passing Protected Swap, (3) Live On-Chain Solidity Revert on a risky token, and (4) the MCP Agent Audit.
* [ ] Published `#BuildwithCMC` post on X linking the demo video and live app.