# Security Review (re-baselined after Tasks 4.0 and 4.0b)

Scope: current code at the 4.0b commit. The original Task 4.1 review is kept below as an appendix. Every finding that concerned the x402 payment path, the sponsor wallet or Base Mainnet USDC is **superseded by Task 4.0** (that code was deleted).

## Summary

| Severity | Found | Fixed | Open |
|---|---|---|---|
| Critical | 0 (1 audit advisory, dev-only, see L-1) | 0 | 0 |
| High | 1 | 0 | 1 accepted (nested `zod` 3.x, unreachable, L-2) |
| Medium | 3 | 3 | 0 |
| Low | 6 | 2 | 4 |

## Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| M-1 | Medium | REST and MCP calls drew on the same CoinMarketCap key but had separate, unrelated limits (MCP 25/min, REST none app-wide), so combined bursts could exceed the key's per-minute plan limit. Probe confirmed one shared counter. | Fixed: one shared budget gate in front of every REST and MCP request (classes critical, stream 20%, agent 40%), fail-closed when Redis is down. |
| M-2 | Medium | A real HTTP 429 from CoinMarketCap was reported as a generic 4xx, with no backoff and no breaker, so a burst could keep hammering the key. | Fixed: Retry-After honoured, max 2 jittered retries, 30 s circuit breaker, 503 `RATE_BUDGET` with `Retry-After`. Nothing is signed when the gate refuses. |
| M-3 | Medium | MCP wrong-key behaviour: a rejected key returns HTTP 200 with `isError`, indistinguishable from a tool error. | Fixed in handling: step 1 (`search_cryptos`) is mandatory, so a bad key halts the audit; only the optional on-chain step can be skipped. No secret appears in any response, trace or error. |
| L-1 | Low (audit says Critical) | `cross-spawn` 7.0.x (Windows batch-file injection) pulled in by eslint, dev only. | Fixed with an override to 7.1.x. |
| L-2 | Low (audit says High) | `zod` < 4.6.6 nested inside the Coinbase CDP SDK (3.x line, no 3.x fix). It is a dead import path of an unused connector; no attacker-supplied data reaches it. | Accepted, documented. |
| L-3 | Low | `uuid` < 11.1.1 (wallet-connector chain) and `stream-json` (Circle SDK scripts) moderate advisories. | Accepted, not reachable from app code. |
| L-4 | Low | `bun.lock` lists `@x402/core` and `@x402/evm` as resolved optional peers of the Coinbase SDK (Bun resolves them itself; they are not dependencies of the app). The build aliases every specifier to a stub, and a test fails if the SDK adds one. | Accepted. |
| L-5 | Low | Public RPC `sepolia.base.org` can answer 401 under bursts, which the browser logs as a console error. | Mitigated (transport with fallback, retries, polling at 2 s); the real fix needs a dedicated origin-locked RPC key (not provisioned). 8 of 8 later judge-path runs were clean with no ignored errors. |
| L-6 | Low | Budget counters in non-production use an in-memory store, per instance. Production requires Redis (enforced). | Accepted. |
| I-1 | Info | MCP `initialize` and `tools/list` need no key; only `tools/call` is authenticated. | Documented. |
| I-2 | Info | Unused exports flagged by `report:unused` (generated onchain-* modules, a few types). | Reported by a non-blocking CI job. |

## Checklist re-run on current code

| Check | Result |
|---|---|
| `import "server-only"` at line 1 of every file under `src/lib/cmc`, `src/lib/mcp` (except the key-free allowlist and parser), `risk/signer.ts` and `src/app/api` | Pass (regression test) |
| No client component imports a server module; no CMC host in components | Pass |
| MCP and agent modules never imported by attestation code | Pass (test) |
| Client bundle (`.next/static`, 210 files) contains none of: CMC key, relayer key, deployer key, Basescan key, private RPC URL, `mcp.coinmarketcap.com`, `pro-api.coinmarketcap.com`, the MCP key header name, the payment-add-on scope | Pass, zero findings |
| `/api/agent/audit`: oversized body (413), wrong content type (415), unknown field / tool name (400), `__proto__` and `constructor` tokens | Pass |
| X-Forwarded-For spoofing: only platform IP headers are trusted | Pass |
| 50 concurrent audits from one IP against the per-IP limit and the shared gate | Pass: exactly the per-IP limit succeed, the rest get 429, total upstream requests never exceed the budget |
| Prompt-injection text in MCP output cannot change tool, amount, recipient, or the decision | Pass |
| Burst against a production build with a deliberately small budget (50 attests + 3 audits) | Clean 503 `RATE_BUDGET`, no upstream 429, nothing signed on refusal |
| CSP: no `unsafe-eval`, `frame-ancestors 'none'`, connect-src is self + dedicated RPC origin + sepolia.base.org + WalletConnect, MetaMask SDK and Coinbase endpoints; no mainnet RPC, no payment-add-on origins | Pass (exact-list test) |
| gitleaks over full history (43 commits) | No leaks |
| Sponsor key | Never existed in `.env`, `.env.local`, CI or git history; nothing to rotate. |
| `bun audit` | Remaining: nested `zod`, `uuid`, `stream-json` (all accepted Lows above) |
| Lockfile diff since 4.1 | Dependencies removed: the payment add-on packages. Added: none. Overrides added: `ws`, `cross-spawn`. `vitest` 4.1.x and `zod` 4.6.7 were already in 4.1. |

## Contracts

Unchanged since Task 4.1: 174 Forge tests pass, including the 14 adversarial tests and 4 invariants. Slither: 4 accepted timestamp Lows.

---

# Appendix: original Task 4.1 review (x402-era)

> Superseded where it mentions x402, the sponsor wallet, EIP-3009 or Base Mainnet USDC (all removed by Task 4.0).

# AegisGuard security review (Task 4.1)

Reviewed 2026-11-30 on the full repository (31 commits, contracts, API routes, browser app, dependencies). The method was adversarial: for each item in the task I tried to break the control first, and fixed what broke. Every fix has a test that fails without it. High and Medium findings are all fixed. Lows are listed at the end with the reason each is accepted.

## Summary

| ID | Severity | Area | Finding | Status |
|---|---|---|---|---|
| F-01 | High | API | Rate limits could be bypassed by spoofing `X-Forwarded-For` (the code trusted the leftmost entry, which the client writes) | Fixed |
| F-02 | Medium | API | POST routes read unbounded bodies and accepted any content type (memory pressure, cross-site form posts) | Fixed |
| F-03 | Medium | Browser | No Content-Security-Policy or other security headers | Fixed |
| F-04 | Medium | Dependencies | `tinypool` critical (via vitest), `zod` high, `postcss` and `decode-uri-component` high | Fixed, remainder accepted below |
| F-05 | Low | x402 | `prepareRequest` threw a `TypeError` (not a typed refusal) for `constructor`, `__proto__` and unknown targets | Fixed |
| F-06 | Low | Bundle | A CoinMarketCap hostname appeared in landing-page copy in the client bundle | Fixed |
| F-07 | Info | Repo | gitleaks flagged 24 false positives in full history | Triaged, config added |

No finding was raised against the contracts or the sponsor cap. Both were attacked and held (sections 6 and 5).

## 1. Client bundle: no secrets, no CoinMarketCap hosts

`bun run audit:bundle` (`scripts/audit-bundle.ts`) scans every file in `.next/static` for the values of `CMC_PRO_API_KEY`, `RELAYER_PRIVATE_KEY`, `DEPLOYER_PRIVATE_KEY`, `BASESCAN_API_KEY`, `BASE_SEPOLIA_RPC_URL` (and the sponsor key, Upstash token and mainnet RPC when set), and for `pro-api.coinmarketcap.com` and `mcp.coinmarketcap.com`. It prints names and counts only.

- First run: 210 files, one finding. The endpoint-matrix copy on the landing page contained the text `mcp.coinmarketcap.com` (F-06). It was display text, not a call, but the task expects zero, so the copy now reads "CMC MCP server, /x402/mcp".
- After the fix: 210 files, 0 findings, 5 secret values checked.
- `pro-api.coinmarketcap.com` never reaches the browser: the only module that names it (`src/lib/x402/targets.ts`) is imported by server code and by types.

## 2. `import "server-only"` on line 1

`src/server-boundary.test.ts` enforces rules.md section 1.1 on every commit:

1. Every non-test file under `src/lib/cmc/`, `src/lib/risk/signer.ts` and `src/app/api/` has `import "server-only";` as its first line (more than 15 files).
2. No component, hook or page imports a server-only module at runtime (type-only imports are erased and allowed).
3. No component or hook contains a CoinMarketCap URL.

I proved the second check detects violations by temporarily adding a component that imported `@/lib/cmc/client`: the test failed and named it. All checks pass today.

## 3. gitleaks over full history

gitleaks 8.30.1, `--log-opts="--all"`, 31 commits, 2 MB.

- 24 findings, all rule `generic-api-key`, all false positives:
  - 19 are public 20-byte token or contract addresses in fixtures and tests (`"tokenAddress": "0x95..."`). A private key is 32 bytes, so these are not secrets.
  - 5 are environment variable names inside strings or code (`"X402_SPONSOR_PRIVATE_KEY"`, `env.X402_SPONSOR_PRIVATE_KEY`), one UI field key, and a fake test value.
- Fix: `.gitleaks.toml` extends the default rules and allows only the exact shape `^0x[0-9a-fA-F]{40}$`. The 5 remaining are listed by fingerprint with the file and line in `.gitleaksignore`, so a new occurrence still fails CI.
- Result with the config: no leaks found. I checked the config still catches real shapes: a throwaway repo with a 16-byte hex API key and a 32-byte `PRIVATE_KEY=0x...` produced 2 findings.
- No real secret was ever committed. One close call in Task 2.9 (a pasted `.env.example`) was stopped by the pre-commit scan and never reached history.

## 4. Attacking the API

### F-01 (High): spoofed `X-Forwarded-For` bypasses every rate limit

`clientIp` used the first `x-forwarded-for` entry. A client chooses that entry, so each request could present a new "IP" and a new bucket. That defeats the per-IP limit on `/api/attest`, `/api/radar`, `/api/agent`, `/api/stream` and, most importantly, the sponsor's 2-calls-per-IP-per-24-hours allowance.

Fix (`src/lib/api/http.ts`):
- Trust only what the platform proves: `x-vercel-forwarded-for`, `cf-connecting-ip`, `fly-client-ip` or `x-nf-client-connection-ip` (each overwritten by its edge), and only if the value is a valid IP.
- `x-forwarded-for` is honoured only when `TRUSTED_PROXY_HOPS` (new, default 0) says how many proxies sit in front. The client is then the entry that many places from the end, because each trusted proxy appends. Entries to its left are client-written and ignored.
- Anything else falls into one shared `unknown` bucket. That fails strict, never open.
- A route-wide limit now sits behind every per-IP limit (`enforceLimits`), so even a caller with many real addresses cannot spend more than the route allows: attest 300/min, radar 600/min, agent 60/min, x402 120/min, stream 120/min, regime 1200/min.

Tests (`src/lib/api/hardening.test.ts`): spoofed entries ignored; the trusted hop is the right one for 1, 2 and 3 hops; non-IP values rejected; 23 attest requests each with a fresh spoofed header are blocked at request 21; 302 requests each with a fresh platform IP are blocked at request 301.

### F-02 (Medium): unbounded bodies and any content type

Handlers called `request.json()`, which buffers an attacker-sized body, and accepted `text/plain` or form encodings, which a hostile web page can send cross-site without a preflight.

Fix: `readJsonBody(request, maxBytes)` requires `application/json` (415 otherwise), rejects a declared `Content-Length` over the cap (413), and enforces the cap while streaming, so a missing or lying header cannot defeat it. Caps: attest 2 KB, agent 1 KB, x402 16 KB. Invalid UTF-8, truncated or empty JSON gives 400, never 500. New error codes `PAYLOAD_TOO_LARGE` (413) and `UNSUPPORTED_MEDIA_TYPE` (415).

Tests: oversized body, a lying `Content-Length`, form and text posts (also in the browser suite against the production build), malformed bodies, and a check that a rejected request never reaches the upstream fetch.

### Address handling and field smuggling

`/api/attest` already required EIP-55 checksums for mixed-case input and `.strict()` bodies. Tests now confirm a wrongly-cased address, a non-hex address and an extra field each return 400.

### SSRF through the x402 target

The route accepts a target key from a fixed list of four, never a URL, and builds the URL server-side. Adversarial inputs tried (all refused or neutralised, see the tests): `https://evil.example/...`, `../../etc/passwd`, `dexSearch/../quotes`, `__proto__`, `constructor`, an empty string, a different case; parameter values carrying `&host=evil`, CR/LF header injection, a full URL, `#frag`, a NUL byte and a 65-character string; unknown parameters and prototype keys; malformed addresses and a `network_slug` containing `../`; a disallowed MCP method and an extra MCP field. For every accepted value the resulting URL still has host `pro-api.coinmarketcap.com`, path `/x402/v1/dex/search` and exactly one query key. Redirects are never followed (`redirect: "manual"`, a 3xx is an error).

### F-05 (Low): non-typed failure for odd target keys

`prepareRequest("constructor", ...)` read `X402_TARGETS.constructor` (a function) and crashed with a `TypeError`. It could not be reached through the route (the schema is an enum) but a library function should refuse cleanly. It now checks `Object.hasOwn` and throws `TARGET_NOT_ALLOWED`.

## 5. Racing the sponsor cap

The cap logic is a single Lua script on Upstash (`INCRBY`, then `DECRBY` and return -1 when over the cap), so the check and the increment cannot interleave. I attacked it against a **real Redis 8** rather than a fake: `bun run verify:sponsor-cap` speaks the Upstash REST wire format but runs each command on a real server.

| Attack | Result |
|---|---|
| 600 simultaneous reservations from two independent "serverless instances", room for exactly 200 | 200 granted, final total 2,000,000 (= the cap) |
| A sampler reading the total every millisecond while that ran | peak 2,000,000, never above the cap |
| 100 further requests with the cap full | 0 granted, total unchanged |
| 50 releases (failed payments), then 120 parallel reservations | exactly 50 granted, total back to the cap |

No fix was needed. Layered on top: kill switch, 2 sponsored calls per IP per 24 hours (now un-spoofable, F-01), a $0.02 per-call ceiling, Base USDC only, and the allowlist.

## 6. Contract invariants re-verified

`forge test`: 174 tests pass (was 156). New files:

`test/Adversarial.t.sol` (14 tests, including fuzz):

| Attack | Test | Result |
|---|---|---|
| Replay of a used signature | `test_replay_sameSignatureCannotBeUsedTwice`, `..._viaAgentGuardAfterDirectUse` | `InvalidNonce(1, 0)` |
| Attacker front-runs with a stolen attestation | `test_stolenAttestationIsUselessToAnotherAccount` | `AttestationBindingMismatch`, victim's own call still works |
| Stolen attestation through the agent path | `test_stolenAttestationCannotDrainTheVictimThroughTheGuardPath` | `NoActiveGrant` / `AttestationBindingMismatch` |
| Anyone but the guard calling `executeProtectedSwapFor` (user, other, owner) | `test_nobodyButTheGuardCanSpendAnotherUsersBalance` | `NotTrustedAgentGuard` |
| Attestation for token A used to buy token B | `test_attestationForOneTokenCannotBuyAnother` | `AttestationBindingMismatch` |
| High-s malleated twin of a valid signature | `test_highSMalleatedTwinOfAValidSignatureIsRejected` | `InvalidRelayerSignature` |
| Signature by a non-relayer; signature for another verifier deployment | two tests | `InvalidRelayerSignature` |
| Random garbage signatures | `testFuzz_garbageSignaturesNeverVerify` | never verifies |
| A failed swap burning a nonce; skipping a nonce | `test_aFailedSwapDoesNotBurnTheNonce_andNonceCannotBeSkipped` | nonce unchanged; `InvalidNonce(0, 5)` |
| A stranger burning a user's nonce at the verifier | `test_nobodyCanBurnAUsersNonceThroughTheVerifierDirectly` | `UnauthorizedConsumer` |
| Expired (61 s) and future-dated attestations | `test_expiredAndFutureAttestationsFailAtTheVault` | reverts / `AttestationFromFuture` |
| An agent overspending its grant or the owner's funds | `testFuzz_agentSpendNeverExceedsGrantOrOwnerCap` | spent never exceeds budget or deposit |

`test/VaultInvariants.t.sol`: a handler plays 128,000 random calls per invariant (deposit, withdraw, policy edits, swaps with random risk numbers, three users). After every sequence: the vault's mUSDC equals exactly what it owes, its swap output equals exactly what it owes, the sum of nonces equals the number of successful swaps, and the router never keeps an allowance. About 7% of the random swaps succeed, so the invariants are exercised, not vacuous.

`slither .`: 4 findings, all Low `timestamp`, the same accepted set (the 60-second TTL, swap deadline and grant expiry compare `block.timestamp` by design). `forge fmt --check` is clean.

## 7. Content-Security-Policy and headers (F-03, Medium)

There were no security headers. Now:

- A per-request nonce in `src/middleware.ts` feeds the policy built by `src/lib/security/csp.ts`. The root layout renders per request so Next can stamp the nonce on its scripts.
- Production policy: `script-src 'self' 'nonce-…' 'strict-dynamic'` (no `unsafe-eval`, no `unsafe-inline` for scripts), `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `default-src 'self'`, `upgrade-insecure-requests`.
- `connect-src` is `'self'` plus the Base public RPCs, the origin of `NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL` (origin only, so a token in the path is never copied into the header), WalletConnect, Coinbase Wallet and the MetaMask SDK. No wildcard scheme and no bare `https:`.
- Static headers on every response: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups` (wallet popups must be able to message back), and in production `Strict-Transport-Security` and `X-Frame-Options: DENY`. `X-Powered-By` is removed.
- Development stays embeddable in the Arc Studio preview (no `frame-ancestors`) and allows eval for hot reload.

Testing it in a real browser found two mistakes in my first draft of the policy that unit tests could not: `interest-cohort` is an unrecognised `Permissions-Policy` feature (a console warning on every page; removed), and the MetaMask SDK opens a `wss://metamask-sdk.api.cx.metamask.io` socket that the policy blocked (now allowed). The browser suite (`e2e/security.spec.ts`) checks every page's headers on the production build, a fresh nonce per response that appears on the page's scripts, API responses, that an injected inline handler and `eval` are refused, and that form-encoded and text posts to the API get 415.

Not exercised in a browser: WalletConnect and Coinbase Wallet flows (no WalletConnect project id is configured here). Their origins are listed from those SDKs' documented endpoints; if a flow logs a CSP violation, add the origin named in the console message to `src/lib/security/csp.ts`.

## 8. Dependencies

`bun audit` started at 16 vulnerabilities (2 critical, 4 high, 10 moderate) and is at 5 (1 high, 4 moderate).

- Fixed: `vitest` 3.x to 4.1.x (removes critical `tinypool` and the moderate vitest/mocker advisories; all 591 tests pass on the current versions); `zod` 3 to 4.6.7 (high; the migration touched four lines, all tests pass); `postcss` and `decode-uri-component` forced to patched versions with `overrides`.
- Pinned exactly: `@x402/core` and `@x402/evm` 2.32.0 (already), `viem` 2.57.5 (already), and now `wagmi` 2.19.5, `@rainbow-me/rainbowkit` 2.2.11, `@tanstack/react-query` 5.108.4 and `next` 15.5.29. The lockfile resolves to the same versions.
- Lockfile review: the `bun.lock` diff for this task is the vitest, zod, postcss and decode-uri-component updates and nothing else. No new package appeared that was not a direct result of those four changes.
- Remaining 5 (accepted, all Low in practice): `zod` 3.x copies nested inside `@coinbase/cdp-sdk` and `@reown/appkit-wallet` (optional wallet connectors; the advisory needs attacker-controlled oversized collections to reach those schemas, which this app never passes them); `uuid` below 11.1.1 inside the MetaMask SDK and Circle SDK (the flagged call, `buf` with v3/v5/v6, is not used); `stream-json` inside the Circle developer SDK, which only the deploy scripts load, never the app.

## Accepted Lows and residual risk

- **Owner-set router and tokens.** The vault owner chooses the swap router and the input-token allowlist, and there is no pause or rescue function by design. A compromised owner key could point the vault at a hostile router (each swap is still bounded by the user's `minAmountOut` and the 1:1 balance accounting). Mitigation for mainnet: a multisig owner and a timelock, outside this hackathon scope.
- **`payTo` of the x402 challenge is not pinned.** CMC's real challenge showed a different address from its docs. The sponsor is bounded by the $2.00 lifetime cap, the $0.02 per-call ceiling and Base USDC only, and the address is recorded in every proof.
- **`style-src 'unsafe-inline'` and `img-src https:`.** Component libraries inject style tags and wallet icons come from many CDNs. Neither can run script.
- **CSP and the WebSocket plan.** The WebSocket relay runs server-side, so it needs no `connect-src` entry.
- **Contract exclusion in the top-10 figure (D11).** A malicious token could park supply in its own contract to be excluded. Both numbers are always returned and the share is shown; a hard cap on the excluded share is still open (see memory.md).
- **`AEGIS_E2E_VOLATILE_STORES=1`** lets a production build skip Upstash for the test harness. It must never be set in a deployment; the env tests pin both the refusal and the exception.
- **Error log text.** Unexpected route errors log the error's message with URLs removed. A message that embedded a secret in plain text would reach the logs; none of the current code paths does.
- **Browser agent key.** The agent's test key lives in `sessionStorage`, so an XSS bug would expose a throwaway testnet key. The CSP above makes that XSS far harder, and the key never leaves the tab (a test asserts no request body or header contains it).

## Verification summary

- `bun run check` clean; 591 Vitest tests; 174 Foundry tests (4 are invariant suites of 256 runs, 128,000 calls each); `forge fmt --check` clean; Slither reports only the 4 accepted `timestamp` Lows.
- 41 Playwright tests pass against the production build with the Content-Security-Policy active: routes, loaded screens, overlays, the security headers, and the judge path with real CoinMarketCap data and real Base Sepolia transactions.
- `bun run audit:bundle`: 210 client files scanned for 5 secret values and 2 CoinMarketCap hostnames, no findings.
- gitleaks 8.30.1 over all 31 commits: no leaks with the committed config and the 5 reviewed fingerprints; a planted secret is still detected.
- Lighthouse (mobile, landing page, with the CSP): performance 99, accessibility 100, SEO 100, best practices 96. The 4 points come from one "Issues panel" entry of type Content Security Policy that Lighthouse's Chrome logs over plain `http://localhost` (it carries no detail, and the same browser logs no console violation across the 41 tests). Not reproducible with a real console message, so recorded here rather than loosened in the policy; re-check on the HTTPS deployment in Task 4.2.

