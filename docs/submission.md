# DoraHacks submission text and #BuildwithCMC post

Replace `[REPO URL]`, `[LIVE URL]` and `[VIDEO URL]` before you submit. Everything else comes from the README and memory.md.

## Project name

AegisGuard

## One-line pitch

A risk-gated swap vault on Base: live CoinMarketCap holder, security and liquidation data is signed into a 60-second attestation that a Solidity vault enforces, and MCP agents spend only inside an onchain budget.

## Description

AegisGuard puts CoinMarketCap data between a trader and a bad swap. Before a swap, the server reads live CoinMarketCap DEX holder, security, pool and derivatives-liquidation data, scores the token from 0 to 100, and signs a short-lived EIP-712 attestation. The `AegisGuardVault` contract on Base Sepolia checks that signature, the owner's own policy and a per-user nonce, and reverts anything that breaks them. The risky-token demo is a real transaction that the chain rejects with the vault's own error, not a UI warning.

It has three modules:

- **CohortPulse** shows who holds a token: top-10 concentration (with labelled contracts excluded and both figures shown), dev and sniper share, contract and security flags, pool depth and the safety score.
- **CascadeGuard** turns CoinMarketCap liquidation data into a market regime (NORMAL, ELEVATED, CASCADE_HALT) that the vault enforces. A shock slider shows the effect on score and price impact.
- **AgentGuard** lets an agent audit a token over CoinMarketCap's MCP server and swap only inside a budget the owner granted and can revoke. The audit is a fixed, auditable sequence (resolve, quotes, global metrics and derivatives, on-chain holder metrics, rule-based decision) and shows each step's tool, latency and cache state.

## How CoinMarketCap is used

- 8 REST endpoints: `/v1/dex/holders/list`, `/v1/dex/holders/tag_count`, `/v1/dex/security/detail`, `/v4/dex/pairs/quotes/latest`, `/v1/dex/token/pools`, `/v1/dex/token-liquidity/query`, `/v5/derivatives/liquidations/quotes/latest` and `/v5/derivatives/liquidations/cryptocurrency/list/latest`.
- The WebSocket stream (`onchain@holders_metrics`, `onchain@liquidity_event`) for live alerts, with a cached polling fallback where a host cannot hold a socket.
- The CoinMarketCap MCP server: the server lists 23 tools and AegisGuard allows only 5 read-only ones (`search_cryptos`, `get_crypto_quotes_latest`, `get_global_metrics_latest`, `get_global_crypto_derivatives_metrics`, `get_crypto_metrics`).
- One shared call budget covers REST and MCP, because a probe showed they draw on the same per-minute counter and cost 1 credit per call.

## What is real and what is a mock

Real: CoinMarketCap data (Base Mainnet tokens), the attestation, the vault, the verifier and the agent guard (verified on Basescan), and every transaction. Mock: the swap tokens (mUSDC, mWETH, mDEGEN) and the swap router, which live on Base Sepolia so anyone can try it for free.

## Contracts (Base Sepolia, verified)

- CMCRiskVerifier `0xbE1a1c02f6373EA63392A6d6E27917F5ea6C4264`
- AegisGuardVault `0x9CE69b014Cb545f87543E2Bb92F8Dd49c70A2062`
- AgentBudgetGuard `0x1850F2EDe7979909455641565E963516fA8F0684`

## Quality

174 Foundry tests (including adversarial tests and invariants), 584 unit tests, 41 browser tests that run a real-transaction judge path with zero console errors, and a security review in `agents_files/security-review.md`. Lighthouse on the landing page (mobile, 2026-12-02): performance 99, accessibility 100, best practices 96, SEO 100.

## Try it in two minutes

See the Judge Quick-Start in the README: a passing swap, a verified Solidity revert, and an agent MCP audit.

## Links

- Live app: [LIVE URL]
- Code: [REPO URL]
- Demo video: [VIDEO URL]

## #BuildwithCMC post (X)

```
Built AegisGuard for #BuildwithCMC: live @CoinMarketCap holder, security and liquidation data gets signed into a 60s attestation, and a Solidity vault reverts risky swaps onchain. Plus MCP agents with onchain budgets. [LIVE URL] [REPO URL]
```
