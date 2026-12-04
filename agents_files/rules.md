# Project Engineering & Development Rules (`rule.md`) — AegisGuard

> **Scope:** Authoritative engineering, security, architecture, and hackathon-compliance rules for **AegisGuard** (Base Sepolia only; Base Mainnet is a CoinMarketCap data label, never an execution chain). Every human contributor and AI coding assistant MUST adhere to these rules alongside `prd.md`.
>
> **Normative Keywords:** **MUST**, **MUST NOT**, **REQUIRED**, **SHOULD**, and **MAY** are to be interpreted strictly as enforceable engineering directives.

---

## 1. Repository Structure & Architectural Boundaries

All source code MUST obey a clean, unidirectional dependency structure so server secrets never leak into client bundles and smart contract ABIs remain the single source of truth.

~~~text
aegisguard/
├── contracts/                  # Foundry workspace (Solidity ^0.8.24)
│   ├── src/
│   │   ├── CMCRiskVerifier.sol
│   │   ├── AegisGuardVault.sol
│   │   ├── AgentBudgetGuard.sol
│   │   └── mocks/              # Testnet MockSwapRouter & MockERC20 only
│   ├── test/                   # Unit, revert, and fuzz tests
│   ├── script/                 # Base Sepolia deploy scripts
│   └── foundry.toml
├── src/
│   ├── app/                    # Next.js App Router pages & Route Handlers
│   │   ├── api/                # Server-only endpoints (/attest, /radar, /regime, /agent/audit, /stream)
│   │   ├── swap/
│   │   └── agent/
│   ├── lib/
│   │   ├── cmc/                # Server-only CMC REST, WebSocket, and LRU cache
│   │   ├── mcp/                # Server-only CMC MCP client, tool allowlist, result schemas
│   │   ├── risk/               # Deterministic scoring, scaling & EIP-712 signer
│   │   ├── contracts/          # Generated ABIs, deployed addresses, wagmi config
│   │   └── registry/           # Canonical Base Mainnet <-> Sepolia token map
│   ├── components/             # Pure React UI & API Inspector Drawer
│   └── hooks/                  # Custom wagmi/viem & SSE hooks
├── prd.md
├── rule.md
└── README.md
~~~

### Boundary Rules
1. **Strict Server-Only Isolation:** Every file under `src/lib/cmc/`, `src/lib/mcp/` (except the key-free `allowlist.ts` and `parse.ts`), `src/lib/risk/signer.ts`, and `src/app/api/` MUST include `import "server-only";` at line 1.
2. **No Cross-Layer Leakage:** React components under `src/components/` MUST NOT call CoinMarketCap URLs (REST or MCP) directly and MUST NOT import server-only modules.
3. **Single Source of Truth for ABIs:** Contract ABIs MUST be exported from Foundry build artifacts into `src/lib/contracts/abis/` via a repeatable script (`pnpm sync:abis`). Never hand-edit ABI JSON arrays.

---

## 2. Security, Secrets & Fail-Closed Invariants (Zero Tolerance)

1. **No Client-Exposed Secrets:** `CMC_PRO_API_KEY` (which is also the MCP key, sent as `X-CMC-MCP-API-KEY`) and `RELAYER_PRIVATE_KEY` MUST NEVER be prefixed with `NEXT_PUBLIC_`, logged to `stdout`, returned in HTTP responses, or serialized into the API Inspector Drawer.
2. **Git & Environment Hygiene:**
   * `.env`, `.env.local`, and `broadcast/**/dry-run` files containing keys MUST be listed in `.gitignore`.
   * `.env.example` MUST document every required environment variable with empty placeholder values.
   * Before every push, contributors MUST run a secret scan (e.g., `gitleaks` or regex check) across staged diffs.
3. **Fail-Closed Risk Enforcement:** If a required CMC endpoint (`holders`, `security/detail`, `liquidations`, or `pools`) times out, returns HTTP $\ge 400$, or returns null coverage for a token:
   * The Risk Relayer MUST NOT fabricate safe defaults (`0%` dev share or `safetyScore = 100`).
   * The Risk Relayer MUST fail closed (either aborting attestation with HTTP `503` and structured diagnostics, or setting `criticalRiskFlags |= 0x80` and `safetyScore = 0`).
4. **MCP Is Server-Side, Allowlisted and Untrusted (amended by D12):** The CoinMarketCap MCP server is reached only from `src/lib/mcp/` on the server.
   * The URL is one hardcoded constant (`https://mcp.coinmarketcap.com/mcp`). No client input can supply a URL, host or redirect; any redirect is refused.
   * Only tools in the constant allowlist (`search_cryptos`, `get_crypto_quotes_latest`, `get_global_metrics_latest`, `get_global_crypto_derivatives_metrics`, `get_crypto_metrics`) may be called; anything else is rejected before the network. Generic skill runners are never allowlisted.
   * Every result is untrusted: Zod-parsed, size-capped, and never interpolated into prompts, SQL, logs of secrets or UI HTML. A 4s timeout, JSON-RPC error, schema mismatch or empty result fails closed and the agent MUST NOT proceed to a swap.
   * MCP data is advisory only and MUST NEVER feed the signed EIP-712 struct; the swap still needs the REST-based `/api/attest` attestation.
   * Budget: per-IP audits per hour (`AGENT_AUDITS_PER_HOUR`, default 10), an app-wide ceiling of 25 MCP requests per minute, at most 2 requests in flight, and a 30s dedup cache.
   * The `X-CMC-MCP-API-KEY` header name and value MUST be redacted in logs, the API Inspector, errors and responses.

---

## 3. CoinMarketCap API, WebSocket & MCP Integration Rules

1. **Verified Endpoints Only:** Backend code MUST only call endpoints verified on the hackathon Startup tier, or the allowlisted MCP tools, documented in `prd.md`:
   * DEX Holders: `POST /v1/dex/holders/list`, `GET /v1/dex/holders/tag_count`
   * Go+ Security & Pair Quotes: `GET /v1/dex/security/detail`, `GET /v4/dex/pairs/quotes/latest?aux=holders,security_scan`
   * DEX Pool Liquidity: `GET /v1/dex/token/pools`, `GET /v1/dex/token-liquidity/query`
   * Derivatives Liquidations: `GET /v5/derivatives/liquidations/quotes/latest`, `GET /v5/derivatives/liquidations/cryptocurrency/list/latest`
   * WebSocket Stream: `wss://pro-stream.coinmarketcap.com/v1` (`onchain@holders_metrics`, `onchain@liquidity_event`)
   * MCP (authenticated with `X-CMC-MCP-API-KEY`): `https://mcp.coinmarketcap.com/mcp`, `tools/call` for the five allowlisted tools
2. **Zero Mocked Market Data:** Production and testnet judge environments MUST ALWAYS serve real, live CoinMarketCap API responses. Mock fixtures are permitted **strictly** inside automated unit tests (`*.test.ts`).
3. **Canonical Mainnet-to-Testnet Token Mapping:** Because CMC indexes Mainnet pools rather than Base Sepolia pools, `src/lib/registry/tokens.ts` MUST maintain an explicit, audited map pairing Base Mainnet token contracts (queried on CMC) with Base Sepolia ERC-20 test contracts (executed in `AegisGuardVault`). Every response MUST include `dataSourceChain: "base-mainnet"` and `executionChain: "base-sepolia"` so the API Inspector Drawer remains 100% transparent.
4. **Caching & Credit Protection:**
   * All REST CMC requests MUST pass through a server-side LRU cache with strict TTLs: `15s` (pair quotes & liquidations), `20s` (holders & pool liquidity), `60s` (Go+ security detail), and `30s` (MCP call deduplication, `MCP_TTL`).
   * Upstream CMC WebSockets MUST be singleton-multiplexed on the server (using at most $2$ of the $10$ Startup WebSocket slots) and fanned out to browsers via Server-Sent Events (`/api/stream`).
5. **Mandatory API Inspector Telemetry:** Every backend route invoking CMC MUST attach a sanitized `inspectorTrace` array containing `{ endpoint, method, authMode, httpStatus, latencyMs, cacheHit, timestamp, sanitizedPayload }` (with all auth headers stripped) so the frontend **API Inspector Drawer** automatically proves live API usage.
6. **MCP Call Traceability:** Every MCP request MUST produce an `inspectorTrace` entry with `authMode: "mcp-key"`, endpoint `mcp:initialize`, `mcp:tools/list` or `mcp:tools/call:<tool>`, method `POST`, sanitized arguments and a size-capped sanitized result, so the drawer proves the live handshake and every tool call.

---

## 4. Deterministic Risk Math & EIP-712 Attestation Rules

1. **Integer Scaling Only:** Floating-point numbers MUST NEVER cross into EIP-712 structs or Solidity contracts.
   * All percentage ratios (`devSniperBps`, `top10Bps`) MUST be rounded conservatively upward (`Math.ceil`) into basis points in $[0, 10{,}000]$ so rounding never weakens user safety thresholds.
   * All USD amounts (`macroLiq1hUsd`, `poolLiquidityUsd`) MUST be floored (`Math.floor`) into whole-dollar `uint64` values (conservative for liquidity; ceiled for liquidation stress).
2. **Exact Schema Parity:** The TypeScript `viem` EIP-712 typed-data definition in `src/lib/risk/eip712.ts` MUST match `CMCRiskVerifier.sol` field-for-field, type-for-type, and in exact order:
   * Domain: `{ name: "AegisGuard", version: "1", chainId, verifyingContract }`
   * Primary Type: `RiskAttestation`
   * Fields: `user (address)`, `tokenOut (address)`, `devSniperBps (uint16)`, `top10Bps (uint16)`, `criticalRiskFlags (uint8)`, `safetyScore (uint8)`, `macroLiq1hUsd (uint64)`, `poolLiquidityUsd (uint64)`, `issuedAt (uint64)`, `nonce (uint256)`.
3. **Freshness & Replay Enforcement:**
   * `issuedAt` MUST be generated using server UTC epoch seconds at the exact moment CMC data is assembled.
   * `MAX_ATTESTATION_AGE` MUST be immutable at `60` seconds.
   * Frontend swap flows MUST fetch a fresh attestation immediately prior to prompting the wallet signature, never caching signed attestations across user actions.
4. **Canonical Scoring Formula:** The TypeScript scoring module MUST implement the exact formula from `prd.md` Section 6 ($S_{\text{token}} \in [0, 100]$) and include unit tests verifying boundary conditions ($0$, $50$, $100$, critical Go+ override, and `CASCADE_HALT` threshold at $\$150\text{M}$).

---

## 5. Solidity & Foundry Smart Contract Standards

1. **Compiler & Libraries:**
   * All contracts MUST pin `pragma solidity ^0.8.24;` with optimizer enabled (`runs = 200`).
   * MUST use audited **OpenZeppelin Contracts v5** (`EIP712`, `ECDSA`, `ReentrancyGuard`, `SafeERC20`, `Ownable`) for cryptography, token transfers, and access control. Never roll custom signature recovery or ERC-20 transfer wrappers.
2. **Strict Security Patterns:**
   * **Checks-Effects-Interactions (CEI):** Always verify EIP-712 signatures, increment nonces, validate policies, and update vault/agent accounting *before* calling external DEX routers or transferring tokens.
   * **Reentrancy Guards:** All state-changing functions touching ERC-20 or native ETH balances (`deposit`, `withdraw`, `executeProtectedSwap`, `executeAgentSwap`) MUST carry `nonReentrant`.
   * **No Unbounded Loops:** Storage arrays MUST NOT be iterated unboundedly inside state-changing transactions.
   * **Zero Arbitrary External Calls:** `AegisGuardVault` MUST only route swaps through an owner-allowlisted `swapRouter` address.
3. **Custom Errors Over Revert Strings:**
   * All failure paths MUST use typed Solidity `error` declarations (e.g., `DevSniperThresholdBreached(uint16 actual, uint16 maxAllowed)`, `MacroCascadeHaltActive(uint64 actualLiq1h, uint64 maxAllowed)`, `GoPlusRiskBlocked(uint8 flags)`, `AttestationExpired(uint64 issuedAt, uint256 currentTimestamp)`).
   * String `require(..., "...")` messages are prohibited in production contracts to minimize gas and enable deterministic frontend error decoding.
4. **Events & NatSpec:**
   * Every policy change, deposit, withdrawal, verified attestation, agent grant/revocation, and executed swap MUST emit an indexed event.
   * All `external` and `public` functions MUST include concise NatSpec (`@notice`, `@param`, `@return`).
5. **Foundry Testing Mandate:**
   * Every custom error in all three contracts MUST have at least one dedicated `vm.expectRevert(...)` test.
   * Policy threshold comparisons and `AgentBudgetGuard` spend ceilings MUST include Foundry fuzz tests (`testFuzz_*`).
   * Core contract test coverage (`forge coverage`) MUST remain $\ge 90\%$ lines before merging to `main`.

---

## 6. React, TypeScript & Web3 Frontend Standards

1. **Strict TypeScript & Runtime Validation:**
   * `tsconfig.json` MUST enforce `"strict": true` and `"noUncheckedIndexedAccess": true`.
   * The `any` type is forbidden; use `unknown` paired with **Zod** schema parsing for all external CMC responses and API route inputs.
2. **Web3 Library Consistency:**
   * Use `wagmi` v2 and `viem` v2 exclusively across the entire codebase. Do NOT install or mix `ethers.js` or `web3.js`.
   * All token amounts MUST be handled as `bigint` via `viem`'s `parseUnits` / `formatUnits`; never perform arithmetic on JavaScript `number` for wei/token balances.
3. **Resilient Transaction UX:**
   * Every contract write MUST handle 5 explicit UI states: `idle`, `attesting` (fetching EIP-712 proof), `awaiting_wallet`, `confirming_onchain`, and `confirmed` / `reverted`.
   * When a transaction reverts on-chain, the UI MUST decode the Solidity custom error via `viem`'s `decodeErrorResult` and display the exact breached threshold (e.g., *"Blocked by AegisGuardVault: Dev+Sniper 28.4% exceeds your 15.0% cap"*).
   * The Swap Terminal MUST include the **"Bypass UI Pre-Check (Test Smart Contract Firewall)"** toggle so judges can intentionally trigger and verify a real Base RPC revert.
4. **Network Switching & Accessibility:**
   * Automatically detect wrong chains and show a 1-click "Switch to Base Sepolia" prompt. The app never connects to Base Mainnet.
   * All charts (Recharts) and risk badges MUST communicate status via both color AND explicit text/icon labels (never color alone).

---

## 7. Git Workflow, CI Gates & Code Quality

1. **Conventional Commits:** All commits MUST follow `<type>(<scope>): <description>`, using types: `feat`, `fix`, `contracts`, `api`, `ui`, `test`, `docs`, `chore`.
2. **Mandatory Pre-Merge Quality Gate:** No PR or push to `main` is considered passing unless all 5 commands succeed with zero errors:
   ~~~bash
   forge test --gas-report
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm build
   ~~~
3. **Small, Focused Modules:** Keep React components under $250$ lines and backend route handlers thin—delegate business logic to pure, unit-testable functions under `src/lib/`.
4. **No Dead Code or Debug Clutter:** Remove unused imports, commented-out blocks, and raw `console.log` statements before committing (use a structured server logger that redacts secrets).

---

## 8. Hackathon Submission & Judge-Readiness Rules

To maximize scores across the DoraHacks **Build with CMC Round 2** rubric (`Does it work: 30%`, `Usefulness: 25%`, `Interesting API use: 20%`, `Code quality & docs: 15%`, `Presentation: 10%`):

1. **Continuous Documentation Rule:** Whenever a CMC endpoint is added or modified, immediately update the **CMC Endpoints Used** table in `README.md`.
2. **Living API Feedback Log:** Maintain a running bullet list in `README.md` under `## CoinMarketCap API Developer Feedback` recording real friction points, schema nuances, latency observations, or MCP DX findings encountered during implementation (do not write generic praise at the end).
3. **Contract Verification Rule:** Immediately after deploying to Base Sepolia, verify all contract source code on Basescan (`forge script ... --verify`) and record exact addresses + explorer URLs in `README.md` and `src/lib/contracts/addresses.ts`.
4. **Zero-Friction Judge Verification:**
   * Every primary feature MUST be testable in an incognito browser with zero console errors.
   * Curated presets ("Clean Blue-Chip Pool" vs. "High-Risk Token") MUST remain pinned at the top of the Token X-Ray and Swap Terminal so any judge can reproduce a **Passing Swap**, a **Verified Solidity Revert**, and an **Agent MCP Audit** in under $2$ minutes.
5. **Freeze Window:** Freeze feature development at least $6$ hours before **December 9, 2026 (23:59 UTC)** to dedicate the final window exclusively to live deployment checks, the $\le 90$-second demo video, and publishing the DoraHacks submission and `#BuildwithCMC` X post.

---

## 9. AI Coding Assistant Operating Directives

When an AI coding agent generates or modifies code in this repository, it MUST:
1. Check `prd.md` and `rule.md` before creating new files, endpoints, or Solidity interfaces.
2. Refuse to hardcode API keys, private keys, or placeholder mock responses into production API routes.
3. Keep EIP-712 struct fields synchronized across `CMCRiskVerifier.sol`, `src/lib/risk/eip712.ts`, and Foundry tests whenever any attestation field changes.
4. Accompany every new Solidity function or risk formula with corresponding Foundry or Vitest unit tests in the same change set.

---

## 10. Amendments (Task 4.0, testnet-only MCP pivot)

* Supersedes §2.4 (sponsor wallet), the keyless `x402` bullet in §3.1, §3.6 (`x402` handshake proof), the Base Mainnet switch prompt in §6.4, and the "Live `x402`" judge path in §8.4. They are replaced by the MCP rules in §2.4, §3.1, §3.6, §6.4 and §8.4 above. Recorded as Locked Decisions D12 to D16 in `memory.md`.
* The project executes on Base Sepolia only. Base Mainnet remains solely as the CoinMarketCap data source label (`dataSourceChain: "base-mainnet"`).
