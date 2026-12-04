# AegisGuard — Build Task List & Agent Prompts (`tasks.md`)

Drop this file in `/agent_files` next to `prd.md`, `design.md`, `rules.md`, `memory.md`.
Run tasks in order. One task per agent session. Don't start a task until the previous gate is green.

Calendar: Day 1 = Nov 27, 2026. Feature freeze = Dec 9, 17:59 UTC. Submission deadline = Dec 9, 23:59 UTC.

---

## 0. Decisions the Specs Leave Open (Resolved Here)

The three source files collide or go quiet in a few places. These calls are final unless you override them. Paste this block into `memory.md` under `## Locked Decisions` in Task 0.3.

| # | Gap | Decision |
|---|-----|----------|
| D1 | Route naming: PRD says `/` for the radar, design.md says `/radar`. | `/` = landing page. `/radar`, `/swap`, `/agent` = app screens. design.md wins on UI. |
| D2 | `maxSingleSwapUsd` needs a USD value for `amountIn`, but the attestation struct has no price field and the struct can't change (rules.md §4.2). | Protected swaps accept an owner-allowlisted stablecoin as `tokenIn` only (USDC, 6 decimals, treated as $1 notional). ETH/WETH input is a P2 stretch and would need a struct change in all three places. Label the UI "USDC → Token" and note the deviation in README. |
| D3 | Agent path: `AgentBudgetGuard` calls the vault, but `msg.sender` would be the guard, not the owner. | Vault stores a single owner-set `trustedAgentGuard`. It exposes `executeProtectedSwapFor(address owner, ...)`, callable only by that address. Policy applied = the owner's. Funds come from the owner's vault balance. Attestation `user` MUST equal `owner`. |
| D4 | Nonce: verifier uses strictly sequential nonces, relayer is stateless. | Relayer reads `verifier.nonces(user)` over RPC at attest time and signs that value. Two live attestations can share a nonce; the first one consumed wins, the other reverts. Acceptable and documented. |
| D5 | Attestation binding. | Vault MUST check `att.tokenOut == params.tokenOut` and `att.user == owner` before consuming. |
| D6 | `criticalRiskFlags` bit layout (PRD says "bitmask", never defines it). | `0x01` honeypot · `0x02` mintable w/ exploit risk · `0x04` sell tax >10% · `0x08` hidden owner · `0x10` proxy/upgradeable · `0x20` high buy tax · `0x40` reserved · `0x80` DATA_UNAVAILABLE (fail-closed marker, rules.md §2.3). |
| D7 | PRD policy struct vs FR-4.1 field list differ. | PRD §8.2 struct is canonical (it has `minSafetyScore`, `minPoolLiquidityUsd`). UI exposes all of them. |
| D8 | x402 package names (PRD: `@x402/axios` + `@x402/evm`, rules.md: `@x402/evm`). | Agent MUST verify names, versions and API on npm / CMC docs at install time, then record in `memory.md`. Never guess an API surface. |
| D9 | Sponsor wallet cap state. | Persist cumulative spend and per-IP counters in Upstash Redis (or Vercel KV) in production. In-memory Map is dev-only. Serverless cold starts would reset an in-memory cap and break the $2.00 rule. |
| D10 | CMC endpoint response shapes aren't in the specs. | Agent MUST read live CMC docs before writing each adapter, write Zod schemas from real responses, and record any schema surprise in the README feedback log. No invented fields. |

---

## 1. Master Prefix (Prepend to EVERY Prompt Below)

```text
You are building AegisGuard. Before touching anything:
1. Read /agent_files/rules.md, /agent_files/prd.md, /agent_files/design.md, /agent_files/memory.md in full. rules.md is binding (MUST/MUST NOT).
2. Follow memory.md "Locked Decisions" over any conflicting text elsewhere.
3. Scope: do ONLY the task below. No extra features, no drive-by refactors.
4. Never hardcode secrets, never mock market data outside *.test.ts, never use `any`, never add ethers/web3.js.
5. Every new Solidity function or risk formula ships with tests in the same change.
6. When done: run the task's gate commands, fix failures, then append to memory.md (what was built, file paths, deviations, open issues, next task). Commit with Conventional Commits.
7. If a spec is ambiguous or contradicts itself, STOP and ask. Don't improvise.
```

---

## 2. Phase 0 — Foundation (Day 1, Nov 27)

### Task 0.1 — Monorepo scaffold & tooling
**Why:** Everything downstream depends on strict TS, the folder boundaries, and Foundry living in one repo.

```text
Scaffold the repo exactly per rules.md §1.
- Next.js (App Router) + TypeScript + Tailwind + pnpm. tsconfig: "strict": true, "noUncheckedIndexedAccess": true.
- Foundry workspace in /contracts (solc 0.8.24, optimizer runs=200). Install OpenZeppelin Contracts v5 via forge.
- Dependencies: wagmi v2, viem v2, @tanstack/react-query, @rainbow-me/rainbowkit, zod, lru-cache, recharts, lenis, vitest, eslint, server-only. NO ethers/web3.
- Scripts in package.json: typecheck, lint, test (vitest), build, sync:abis (stub for now), scan:secrets (gitleaks or regex over staged diff).
- Create empty folder structure with .gitkeep: src/lib/{cmc,x402,risk,contracts,registry}, src/components, src/hooks, src/app/api.
- .gitignore: .env*, !.env.example, broadcast/**/dry-run, node_modules, .next, out, cache.
- .env.example listing (empty values): CMC_PRO_API_KEY, RELAYER_PRIVATE_KEY, X402_SPONSOR_PRIVATE_KEY, BASE_SEPOLIA_RPC_URL, BASE_MAINNET_RPC_URL, BASESCAN_API_KEY, DEPLOYER_PRIVATE_KEY, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID, NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL. Only NEXT_PUBLIC_ vars may be public; none may be a secret.
- Add src/lib/env.ts (server-only) that Zod-validates all server env at first access and throws a clear error. Never log values.
- Add a structured logger src/lib/logger.ts (server-only) that redacts keys matching /key|secret|private|authorization/i.
```

**Gate:** `pnpm typecheck && pnpm lint && pnpm build` pass; `forge build` passes; `git status` shows no env files tracked.

### Task 0.2 — CI quality gate & secret scanning
```text
Create .github/workflows/ci.yml that runs on PR and push to main: forge test --gas-report, pnpm typecheck, pnpm lint, pnpm test, pnpm build (rules.md §7.2). Add a gitleaks job that fails on any finding. Add a pre-commit hook (husky or lefthook) running scan:secrets and lint-staged. Add commitlint enforcing <type>(<scope>): <description> with types feat|fix|contracts|api|ui|test|docs|chore. Add a short CONTRIBUTING section to README.md.
```
**Gate:** A deliberately fake `RELAYER_PRIVATE_KEY=0x…` in a scratch commit is blocked locally. Remove it afterward.

### Task 0.3 — Initialize `memory.md` and README skeleton
```text
Create /agent_files/memory.md with sections: Locked Decisions (paste D1–D10 from tasks.md), Architecture Snapshot, Deployed Addresses, CMC Schema Notes, Open Issues, Task Log (append-only). Create README.md skeleton with headings: Overview, Architecture Diagram (mermaid placeholder), Deployed Contracts, CMC Endpoints Used (table: endpoint | method | auth | TTL | module | purpose), CoinMarketCap API Developer Feedback (empty bullet list), x402 Proof (tx hashes), Setup, Judge Quick-Start (the 2-minute path), Security Model, Known Limitations.
```
**Gate:** memory.md exists and is non-empty; README headings match rules.md §8.

---

## 3. Phase 1 — Smart Contracts (Days 1–3, Nov 27–29)

Order matters: verifier → vault → guard. Each contract is test-first.

### Task 1.1 — Mocks & shared types
```text
In contracts/src create:
- interfaces/ISwapRouter.sol: minimal interface the vault uses: swapExactTokensForTokens-style signature (tokenIn, tokenOut, amountIn, minAmountOut, recipient, deadline) returning amountOut.
- libraries/RiskTypes.sol: RiskAttestation, RiskPolicy, SwapParams structs EXACTLY per prd.md §8 (field names, types, order). Include flag-bit constants from Locked Decision D6.
- mocks/MockERC20.sol (mintable, configurable decimals; testnet only) and mocks/MockSwapRouter.sol (deterministic fixed-rate swap, holds liquidity, pulls tokenIn via transferFrom, sends tokenOut, honors minAmountOut).
All files: pragma ^0.8.24, NatSpec on external/public. Add a README note in contracts/ stating mocks are never deployed to mainnet.
```

### Task 1.2 — `CMCRiskVerifier.sol`
```text
Implement CMCRiskVerifier per prd.md §8.1 and rules.md §5.
- OpenZeppelin v5 EIP712("AegisGuard","1"), ECDSA, Ownable.
- immutable MAX_ATTESTATION_AGE = 60.
- trustedRelayer address with owner-only setRelayer (emit RelayerUpdated). Reject address(0).
- mapping(address=>uint256) public nonces.
- RISK_ATTESTATION_TYPEHASH over the exact 10 fields in order.
- hashAttestation(att) view; verifyAndConsume(att, sig) callable ONLY by an owner-allowlisted consumer (the vault) via a `consumers` mapping with owner-only setConsumer. Without this, anyone could burn user nonces.
- Order: check age (and reject issuedAt > block.timestamp) → recover signer == trustedRelayer → require att.nonce == nonces[att.user] → increment nonce → emit RiskAttestationVerified. 
- Custom errors only: AttestationExpired(uint64,uint256), AttestationFromFuture, InvalidRelayerSignature, InvalidNonce(uint256 expected,uint256 got), UnauthorizedConsumer, ZeroAddress.
Tests (Foundry): happy path; one expectRevert per custom error; replay of the same signature; tampering with each of the 10 fields invalidates the signature (fuzz); signature from non-relayer; chainId domain mismatch via vm.chainId; expiry boundary (exactly 60s passes, 61s fails) using vm.warp.
```
**Gate:** `forge test` green for this contract.

### Task 1.3 — `AegisGuardVault.sol`
```text
Implement AegisGuardVault per prd.md §8.2, rules.md §5, and Locked Decisions D2, D3, D5.
- OZ: ReentrancyGuard, SafeERC20, Ownable.
- balances[user][token]; deposit/withdraw (nonReentrant, SafeERC20, zero-amount revert, events).
- setPolicy(RiskPolicy) with sanity bounds (bps ≤ 10_000, minSafetyScore ≤ 100) and PolicyUpdated event.
- Owner-only admin: setSwapRouter (single allowlisted router), setAllowedInputToken(token,bool) (stablecoin allowlist), setTrustedAgentGuard(address).
- executeProtectedSwap(params, att, sig) for msg.sender, and executeProtectedSwapFor(owner, params, att, sig) only callable by trustedAgentGuard. Both delegate to one internal _execute(owner, ...).
- _execute order (CEI — rules.md §5.2): 
  1. require params.tokenIn allowlisted; params.tokenOut == att.tokenOut; att.user == owner; amountIn ≤ policy.maxSingleSwapUsd (USDC 6-dec units; document the unit); deadline not passed.
  2. verifier.verifyAndConsume(att, sig).
  3. Check every policy field and revert with the exact typed errors from prd.md §8.2 (DevSniperThresholdBreached, Top10ConcentrationExceeded, GoPlusRiskBlocked, SafetyScoreTooLow, MacroCascadeHaltActive, PoolLiquidityTooThin) plus SwapAmountExceedsCap, InputTokenNotAllowed, AttestationBindingMismatch, SlippageTooHigh. Treat flag bit 0x80 as always-blocking regardless of blockCriticalGoPlus.
  4. Debit balances[owner][tokenIn]; credit tokenOut balance only after the router call using measured balance delta (not the router's return value).
  5. Approve the router for exactly amountIn (forceApprove), swap, then reset approval to 0.
- No loops over unbounded arrays. No arbitrary external calls: router address only from storage.
- Events: Deposited, Withdrawn, PolicyUpdated, ProtectedSwapExecuted(owner, tokenIn, tokenOut, amountIn, amountOut, nonce).
Tests: every custom error has a dedicated vm.expectRevert test. Fuzz: testFuzz_devSniperBoundary (revert iff actual > max), testFuzz_top10Boundary, testFuzz_swapCap, testFuzz_minScore. Reentrancy test with a malicious token/router mock. Test that withdraw can never exceed balance and that a stranger can't call executeProtectedSwapFor. Test that attestation for token A can't be used to buy token B.
```
**Gate:** `forge test` green; `forge coverage` ≥ 90% lines on Verifier + Vault.

### Task 1.4 — `AgentBudgetGuard.sol`
```text
Implement AgentBudgetGuard per prd.md §8.3.
- AgentGrant struct per spec; key grants by (owner, agent) so one agent can serve many owners without collision. Adjust function signatures accordingly and note it in memory.md.
- grantAgentBudget(agent, token, totalBudget, maxPerTxAmount, durationSec): validate nonzero, maxPerTx ≤ totalBudget, duration bounded (e.g., ≤ 30 days), emits AgentBudgetGranted. Re-granting overwrites and resets spentAmount.
- revokeAgentBudget(agent): owner kill switch, emits AgentBudgetRevoked.
- executeAgentSwap(owner, params, att, sig): msg.sender is the agent. Require grant active, not expired, params.tokenIn == grant.token, amountIn ≤ maxPerTxAmount, spentAmount + amountIn ≤ totalBudget. Increment spentAmount BEFORE calling vault.executeProtectedSwapFor (CEI). nonReentrant. If the vault call reverts the whole tx reverts, so accounting stays consistent.
- Custom errors: NoActiveGrant, GrantExpired, PerTxCapExceeded(uint256,uint256), BudgetExceeded(uint256 requested,uint256 remaining), TokenMismatch, InvalidGrantParams.
Tests: one expectRevert per error; testFuzz_budgetNeverExceeded (any sequence of spends keeps spent ≤ total); expiry via vm.warp; revoke mid-session; agent can't spend another owner's grant; revert in vault leaves spentAmount unchanged; end-to-end agent swap against the real vault + mock router.
```

### Task 1.5 — Security pass, deploy scripts, verification
```text
1. Run `forge coverage` and `forge test --gas-report`; add tests until Verifier+Vault+Guard are ≥ 90% lines.
2. Run slither (if installable) and `forge fmt --check`; fix or document each finding in memory.md.
3. Write script/DeploySepolia.s.sol: deploy MockERC20 (mUSDC 6-dec) + a few mock tokens, MockSwapRouter (seed liquidity), CMCRiskVerifier, Vault, Guard; wire setConsumer, setSwapRouter, setAllowedInputToken, setTrustedAgentGuard, setRelayer (relayer address from env). Deployer key via env, never printed.
4. Write script/DeployMainnet.s.sol ONLY if the plan needs real contracts on Base Mainnet (PRD requires mainnet only for x402 USDC settlement, not contracts). Skip by default and note it in memory.md.
5. Deploy to Base Sepolia with --verify. Record addresses + Basescan URLs in README, memory.md, and src/lib/contracts/addresses.ts.
6. Implement `pnpm sync:abis`: exports ABIs from contracts/out into src/lib/contracts/abis/*.ts as `as const` TS modules. Never hand-edit.
```
**Gate (end of Phase 1):** 100% forge tests pass, ≥ 90% coverage, three contracts verified on Base Sepolia Basescan.

---

## 4. Phase 2 — CMC Relayer & x402 (Days 4–6, Nov 30–Dec 2)

### Task 2.1 — Core server utilities
```text
Under src/lib/ (all server files start with `import "server-only";` at line 1):
- cache/lru.ts: typed TTL LRU wrapper with in-flight request dedup (concurrent identical requests share one promise). Export TTL constants: QUOTES_15S, LIQUIDATIONS_15S, HOLDERS_20S, POOLS_20S, SECURITY_60S, X402_30S.
- inspector/trace.ts: InspectorTrace type { endpoint, method, authMode: "startup-key"|"x402-usdc", httpStatus, latencyMs, cacheHit, timestamp, sanitizedPayload } plus sanitize() that strips auth headers and any value matching key-like patterns. Unit-test sanitize with header, query-string, and nested-body leaks.
- errors.ts: typed ApiError with codes (UPSTREAM_TIMEOUT, UPSTREAM_4XX, NO_COVERAGE, VALIDATION). Routes map these to HTTP statuses; NO_COVERAGE/UPSTREAM_* on required endpoints → 503 with structured diagnostics (rules.md §2.3).
- rate-limit.ts: per-IP limiter backed by Upstash Redis with in-memory fallback in dev only.
```

### Task 2.2 — CMC REST client & Zod schemas
```text
Read the live CMC docs for each endpoint BEFORE coding (Locked Decision D10). Implement src/lib/cmc/client.ts: one fetch wrapper that injects X-CMC_PRO_API_KEY server-side, enforces 3s timeout (AbortController) with a single retry on 5xx/timeout, passes through the cache, and returns { data, trace }. Then one adapter file per endpoint in rules.md §3.1: holders/list, holders/tag_count, security/detail, pairs/quotes/latest (aux=holders,security_scan), token/pools, token-liquidity/query, liquidations quotes, liquidations cryptocurrency list.
- Parse every response with Zod (unknown → schema). Schemas are derived from REAL responses saved once as fixtures in src/lib/cmc/__fixtures__ (tests only).
- Any schema surprise, missing field, or latency anomaly → append to memory.md "CMC Schema Notes" and to README "CoinMarketCap API Developer Feedback".
- Update README "CMC Endpoints Used" table with each endpoint as you add it (rules.md §8.1).
Unit tests (Vitest, fixtures allowed here): happy parse, malformed payload rejected, timeout → UPSTREAM_TIMEOUT, 4xx → UPSTREAM_4XX, cache hit sets cacheHit=true, concurrent calls dedupe.
```

### Task 2.3 — Canonical token registry
```text
Create src/lib/registry/tokens.ts: typed map of { symbol, mainnetAddress (Base, indexed by CMC), sepoliaAddress (deployed mock from Task 1.5), decimals, preset?: "clean" | "risky" }. Validate with Zod and checksum every address with viem getAddress. Preset A = a clean, deep-liquidity Base blue-chip pair. Preset B = a real, currently high-risk/low-liquidity Base token chosen by querying live CMC data (document why in memory.md and re-verify on Dec 8, because "risky" can go stale). Export resolveForExecution(mainnetAddress) and resolveForData(sepoliaAddress). Every API response MUST carry dataSourceChain:"base-mainnet" and executionChain:"base-sepolia". Unit-test round-trip mapping and that unknown addresses throw.
```

### Task 2.4 — Risk math (pure functions)
```text
Create src/lib/risk/ as pure, side-effect-free modules:
- score.ts: implement prd.md §6.1 EXACTLY (P_cohort, P_security, P_liquidity, P_macro, S_token).
- regime.ts: prd.md §6.2 thresholds (NORMAL <$50M, ELEVATED <$150M, CASCADE_HALT ≥$150M).
- slippage.ts: prd.md §6.3 (L_eff, price impact) with δ clamped to [0, 0.5].
- scale.ts: integer scaling per rules.md §4.1 — Math.ceil for bps (dev/sniper, top10), clamp [0,10000]; Math.floor for poolLiquidityUsd; Math.ceil for macroLiq1hUsd (stress is conservative-up); clamp to uint64 max; reject NaN/Infinity/negatives by throwing.
- flags.ts: map Go+ fields → criticalRiskFlags bitmask per D6; missing required field → set 0x80.
- assemble.ts: takes validated CMC adapter outputs (or ApiError) and returns the attestation payload. ANY required-endpoint failure → either throw 503-class error or {criticalRiskFlags |= 0x80, safetyScore = 0}. Never default to safe values.
Tests (rules.md §4.4): scores at 0, 50, 100; critical Go+ override; CASCADE_HALT at exactly $150,000,000 and $149,999,999; ceil/floor edge cases (e.g., 14.9999% → 1500 bps); fail-closed paths; property test that scale outputs are always integers within bounds.
```

### Task 2.5 — EIP-712 signer with Solidity parity
```text
Create src/lib/risk/eip712.ts (typed-data definition, shared, no secrets) and src/lib/risk/signer.ts (server-only; signs with RELAYER_PRIVATE_KEY via viem privateKeyToAccount.signTypedData). Domain {name:"AegisGuard", version:"1", chainId, verifyingContract}. Types match CMCRiskVerifier.sol field-for-field in order (rules.md §4.2). issuedAt = floor(Date.now()/1000) at assembly time. Read nonce on-chain via publicClient (D4).
Parity tests: (a) Foundry test dumps hashAttestation for a fixed fixture to a JSON file; (b) a Vitest test computes hashTypedData for the same fixture and asserts equality; (c) a script signs with the relayer key and calls verifier via `cast call`/viem simulate on Sepolia to confirm acceptance. Add a CI check that fails if either side's struct changes without the other.
```

### Task 2.6 — Route handlers: `/api/radar`, `/api/attest`
```text
Thin handlers (rules.md §7.3); logic lives in src/lib. Each begins with `import "server-only";`.
- GET /api/radar?token=<addr|symbol>: resolve via registry → Promise.all of holders, tag_count, security, pools, liquidations (parallelized for the 2.0s p95 target) → return normalized X-Ray + macro + safety score + inspectorTrace[] + dataSourceChain/executionChain. Partial failure on a required endpoint → 503 with diagnostics, not a silent pass.
- POST /api/attest { user, tokenOut }: Zod-validate body (checksummed addresses), per-IP rate limit, fetch fresh data (bypass nothing; cache TTLs already ≤ 60s), assemble, read nonce, sign, return { attestation (bigint fields as decimal strings), signature, digest, inspectorTrace }. Never cache signed attestations (rules.md §4.3).
- Add GET /api/regime for the top-bar pill (liquidations only, 15s TTL).
Tests: route-level with mocked adapters: validation errors → 400, adapter failure → 503, response never contains secrets (assert JSON string doesn't include env key values), p95 timing logged.
```

### Task 2.7 — WebSocket relay + SSE
```text
Implement src/lib/cmc/ws.ts: a singleton upstream connection to wss://pro-stream.coinmarketcap.com/v1 using at most 2 of 10 slots, subscribing to onchain@holders_metrics and onchain@liquidity_event for the registry's mainnet tokens only. Reconnect with exponential backoff + jitter, heartbeat, dedupe subscriptions, Zod-parse every message. Expose GET /api/stream (SSE) that fans out normalized events (t10p, devp deltas, LP removal alerts) to browsers, with per-client backpressure handling and cleanup on disconnect. Note Vercel serverless limits: if long-lived sockets can't be held on the host, document the constraint, and use a fallback (short-interval cached polling behind the same SSE contract) rather than opening a socket per request. Record the decision in memory.md.
```

### Task 2.8 — x402 client, sponsor wallet, MCP
```text
Verify the current x402 packages/API from official docs (D8) and pin versions. Implement:
- src/lib/x402/client.ts: pay-per-call fetch for the four allowed targets (rules.md §3.1 /x402/* paths + https://mcp.coinmarketcap.com/x402/mcp). Capture the 4-stage proof object {challenge402, eip3009Authorization(digest), response200, settlementTxHash} (rules.md §3.6). 30s dedup cache and a session cost ledger (spent vs saved).
- src/lib/x402/sponsor.ts (server-only): sponsored mode using X402_SPONSOR_PRIVATE_KEY with ALL of: lifetime cap $2.00 (persisted per D9, atomic check-and-increment), ≤2 calls per IP per 24h, hard URL allowlist (reject anything not matching the four targets, including redirects), and a kill switch env flag. The cap check happens BEFORE signing.
- BYO-wallet mode: the browser signs EIP-3009 with the connected wallet; the server never sees the user's key.
- POST /api/x402 { mode: "sponsored"|"byo", target, params } thin route.
- src/lib/x402/agent.ts: the "Run AI Agent Audit & Trade" planner: a deterministic, auditable pipeline (search → quote → decide → attempt swap) that returns reasoning steps and costs. Keep decision rules in code; if an LLM is used, treat its output as untrusted and bound it by AgentBudgetGuard.
Tests: allowlist rejects off-list URLs and redirects; cap blocks the 201st cent; IP limiter; cache dedup saves cost; proof object shape.
```
**Gate:** One real $0.01 Base Mainnet x402 call succeeds; tx hash recorded in README and memory.md.

### Task 2.9 — Relayer integration script (Phase 2 exit)
```text
Write scripts/integration.ts (run with tsx): for Preset A and B → GET /api/radar, POST /api/attest, then simulateContract on Sepolia: A must pass eligibility checks, B must revert with the expected custom error under a default policy. Print latency p50/p95 over 20 runs. Fail the script if p95 attestation > 1.2s or any response leaks a secret. Save the output summary to memory.md.
```
**Gate (end of Phase 2):** live signed attestations accepted on-chain via simulation; a real x402 call settled; p95 within target or the gap documented.

---

## 5. Phase 3 — Frontend & Integration (Days 7–9, Dec 3–5)

### Task 3.1 — Design foundation
```text
Implement design.md §2–§5 and §9 only (no pages yet):
- globals.css with every token from §2.2 as CSS variables; Tailwind theme extended to the same tokens.
- Fonts via next/font (Onest, JetBrains Mono, Instrument Serif italic) — no render-blocking external link.
- Adaptive rem grid (§3.2 media queries + applyAdaptiveGrid in a client effect).
- Lenis provider with the unified stopScroll/startScroll lock (§4.1); respect prefers-reduced-motion and (hover: none).
- A small spring helper (§4.2 presets) with CSS-cubic-bezier fallback.
- Icons from §5 as typed components.
- UI primitives (Pill, Badge, Card, Button, Dialog with focus trap + Escape, StatusPill) obeying §2.3 contrast rules: ink #171F44 on jade/pink, NEVER white on them. Status components always pair color with text+icon.
- :focus-visible outline from §9.
Keep each component < 250 lines. Add a /dev/kit page (excluded from production build) showing every primitive.
```

### Task 3.2 — Web3 plumbing
```text
Under src/lib/contracts and src/hooks:
- wagmi config (Base Sepolia + Base Mainnet), RainbowKit/Coinbase Smart Wallet, SSR-safe.
- Wrong-chain guard component with 1-click switchChain (rules.md §6.4).
- Typed hooks: usePolicy, useSetPolicy, useVaultBalance, useDeposit/useWithdraw, useProtectedSwap, useAgentGrant, useGrant/useRevoke. All amounts bigint with parseUnits/formatUnits. No number math on wei.
- useTxLifecycle: state machine idle → attesting → awaiting_wallet → confirming_onchain → confirmed|reverted (rules.md §6.3). Fetch a fresh attestation immediately before the wallet prompt; never reuse.
- decodeContractError.ts: viem decodeErrorResult over the merged ABIs → human strings with actual vs. max (e.g., "Blocked by AegisGuardVault: Dev+Sniper 28.4% exceeds your 15.0% cap"). Unit-test every custom error → message.
- useStream hook for /api/stream SSE with reconnect.
```

### Task 3.3 — API Inspector Drawer
```text
Build the global drawer per design.md §8.4 and FR-4.3: context store collecting inspectorTrace[] from every API response, live call counter badge, entries with method/endpoint/auth badge/status/latency/cache pill and a collapsible JSON viewer. Also render x402 4-stage proofs and EIP-712 digests/tx hashes when present. Defense in depth: run a client-side redaction pass for key-like strings even though the server already sanitizes. Shares the scroll lock, Escape-to-close, focus trap, z-index 115. Add a test that feeds a trace containing a fake key and asserts it never renders.
```

### Task 3.4 — `/radar` screen
```text
Implement design.md §8.1 with prd.md FR-1.x, FR-2.x, FR-4.1:
- Status ribbon (network switcher, live regime pill via /api/regime, Inspector trigger with counter).
- Token X-Ray: search + the two pinned preset pills (rules.md §8.4), Safety Score radial gauge, stacked cohort bar (colors per spec, plus text labels and percentages), Go+ 2×3 matrix with PASS/BLOCK text+icon, LP/cohort live toasts from SSE.
- CascadeGuard: 1h/4h/24h liquidation Recharts bars + top assets + shock slider (δ 0–50%) using slippage.ts live.
- Policy editor: sliders for every RiskPolicy field + blockCriticalGoPlus toggle → "Save Policy On-Chain" via useSetPolicy with full tx lifecycle UI. Show current on-chain values on load.
- Loading skeletons, empty states, and explicit fail-closed diagnostic banner when the API returns 503.
Charts and badges never rely on color alone. Zero console errors.
```

### Task 3.5 — `/swap` screen
```text
Implement design.md §8.2 and FR-4.2: swap card (USDC → target token, execution on Base Sepolia, show dataSourceChain/executionChain), vault deposit/withdraw panel, Live Pre-Flight Checklist (policy vs. fresh telemetry, PASS/BREACH with numbers), 5-state lifecycle bar, Basescan receipt link on success, decoded revert card on failure. Add the "Bypass UI Pre-Check (Test Smart Contract Firewall)" toggle with the dashed pink callout: when ON for a risky preset, skip the UI block and submit the real signed attestation so the Sepolia RPC returns the real custom error (use simulateContract first to surface the decoded error even when gas estimation fails, then allow the real submit). Pin "Preset A / Preset B" at the top. Include a 2-click "Judge Quick-Start" that deposits mock funds (mint faucet button, rate-limited), sets a default policy, and runs Preset A.
```

### Task 3.6 — `/agent` screen
```text
Implement design.md §8.3 with FR-3.x: grant card (create/view/revoke, expiry countdown, per-tx cap, remaining-budget bar, red Revoke button), 4-stage x402 handshake visualizer (402 → EIP-3009 digest → 200 payload → settlement tx link), sponsored vs BYO-wallet toggle with visible remaining sponsor budget and the "2 free calls per IP" notice, cost ledger (spent vs cache savings), and the autonomous agent sandbox ("Run AI Agent Audit & Trade") showing reasoning steps and ending in an executeAgentSwap attempt that either confirms or shows the decoded revert (budget/cap/risk). Provide a dedicated agent test wallet flow so judges don't need to import keys: generate an ephemeral agent key IN THE BROWSER, grant it a budget, and sign agent txs client-side. Never send that key to the server.
```

### Task 3.7 — Landing page (`/`)
```text
Implement design.md §6.0–§6.7 in DOM order: PageLoader, Header, Hero (LiquidXRayReveal canvas per spec incl. idle-frame halt, line-clip H1, telemetry carousel, integrations grid), Mission statement with word reveal, Manifesto pill band, 4 module bento cards, 4 flow rows, stats count-up panel. The hero X-Ray layer MUST use clearly-labelled illustrative content (or real /api/regime numbers), never fake data presented as live. CTAs link to /swap and open the Inspector. Honor prefers-reduced-motion everywhere (loader short-circuits to ready). Keep Lighthouse performance ≥ 85 mobile; lazy-load the canvas below the fold on touch devices.
```

### Task 3.8 — Footer, NavMenu, modals
```text
Implement design.md §6.1 NavMenu overlay, §7 footer (CTA strip, 3-zone colophon, Risk Spectrum gauge whose marker position reads the live regime: 28% NORMAL, ~55% ELEVATED, 82% CASCADE_HALT; monumental Instrument Serif wordmark), and the Policy/Quick-Start modal. All overlays use the shared scroll lock and focus trap.
```

### Task 3.9 — Integration QA (Phase 3 exit)
```text
Add Playwright (or equivalent) e2e for the judge path in an incognito context: connect test wallet → mint → deposit → save policy → Preset A swap confirms → Preset B with bypass reverts with the decoded error shown → sponsored x402 call completes with 4-stage proof → Inspector shows ≥ 6 traces with zero secrets. Assert zero console errors/warnings per page. Run axe checks on all routes. Run at 375px, 768px, 1440px, 2560px widths and fix overflow.
```
**Gate (end of Phase 3):** the full Policy Save → Passing Swap → Verified Revert → Live x402 flow works in-browser end to end.

---

## 6. Phase 4 — Hardening & Submission (Days 10–12, Dec 6–9)

### Task 4.1 — Security review pass
```text
Act as an adversarial reviewer on the whole repo; produce /agent_files/security-review.md with each finding and its fix:
1. grep the client bundle (.next/static) for CMC_PRO_API_KEY, RELAYER_PRIVATE_KEY, X402_SPONSOR_PRIVATE_KEY values and "pro-api.coinmarketcap.com" — expect zero.
2. Confirm `import "server-only"` at line 1 of every file required by rules.md §1.1.
3. Run gitleaks over FULL git history.
4. Attack /api/attest: oversized body, non-checksummed addresses, rate-limit bypass via X-Forwarded-For spoofing (trust only the platform-provided IP), SSRF via the x402 target param.
5. Attempt to exceed the sponsor cap with parallel requests (race condition); fix with atomic Redis ops.
6. Re-verify contract invariants: replay, cross-token reuse, cross-user reuse, expired, future-dated, guard-bypass, stranger calling executeProtectedSwapFor.
7. Check CSP/security headers in next.config (no inline eval, frame-ancestors none, strict connect-src to own origin + RPC + WalletConnect).
8. npm audit / pnpm audit; pin versions of x402 + wallet libs; review lockfile diff.
Fix every High/Medium. Document Lows.
```

### Task 4.2 — Production deploy
```text
Deploy to Vercel. Set env vars server-side only, including BOTH Base Sepolia RPC keys (the private BASE_SEPOLIA_RPC_URL and the origin-allowlisted NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL), the shared-budget variables (CMC_MAX_CALLS_PER_MIN, CMC_AGENT_SHARE, CMC_MONTHLY_CREDIT_SOFT_CAP, CMC_MONTHLY_CREDIT_HARD_CAP, sized to the plan that `GET /v1/key/info` reports) and the Upstash variables. Provision Upstash Redis. Rotate any key that was ever used in a dev machine or pasted anywhere. No wallet is funded with real money: the app is testnet-only. Run scripts/integration.ts against the production URL (it includes the MCP agent audit). Verify SSE works on the host (or the polling fallback is active). Run the e2e suite against production in incognito with zero ignored console errors and at least 3 MCP traces. Re-validate Preset A clean and Preset B still risky on production. Fire /api/attest 50 times in a minute plus 3 agent audits concurrently and confirm RATE_BUDGET 503s are clean and nothing is signed on stale data.
```

### Task 4.3 — README & docs completion
```text
Finalize README per the memory.md skeleton: Mermaid architecture diagram (4 layers + data flow), verified contract addresses + Basescan links, full CMC Endpoints Used table (must match code exactly, MCP row included; diff it against grep of the adapters), Judge Quick-Start (≤ 2 minutes: Pass, Revert, Agent MCP audit), the shared-budget limits table, Security Model (fail-closed, 60s TTL, nonce, MCP allowlist and untrusted output), Known Limitations (single relayer, testnet execution, DEX-only tokens cannot be audited over MCP). Keep the CoinMarketCap API Developer Feedback list concrete (MCP transport, schema and rate-limit observations).
```

### Task 4.4 — Freeze, demo, submission (Dec 9, by 17:59 UTC freeze)
```text
No new features after the freeze. Final gate: forge test --gas-report, bun run typecheck, bun run lint, bun run test, bun run build all green on main; production URL clean in incognito with zero console errors. Prepare (don't invent facts): a ≤ 90-second demo script covering (1) live Cohort & Liquidation Radar, (2) passing protected swap, (3) live Solidity revert on the risky token, (4) the MCP agent audit with its handshake and call ledger. Write the DoraHacks submission text and the #BuildwithCMC post from real numbers in README and memory.md.
```
**Human steps (agent can't do these):** record the video, publish the X post, submit the DoraHacks form, fund the test wallet. Target submission with ≥ 6 hours of buffer.

---

## 7. Session Hygiene Rules for the Agent Operator

Keep sessions short. One task each, then commit and update `memory.md`. If an agent session drifts, start a new one with the Master Prefix and the specific task only; `memory.md` carries the state.

If any task's gate fails twice, stop and escalate instead of loosening a rule. The rules exist to make failures loud, so a gate bypassed once becomes the demo bug a judge finds.

Weekly-critical risks to watch: Preset B going stale, CMC rate-limit spikes during judging, x402 package API drift, and serverless limits on WebSockets.
