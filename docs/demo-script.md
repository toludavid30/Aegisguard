# AegisGuard demo script (90 seconds)

Numbers below were read from the running app on 2026-12-03. Re-read them before you record, because market data moves.

## Before you record (2 minutes, not on camera)

1. Open `/radar` and read the regime pill. The vault refuses every swap while the regime is CASCADE_HALT (it was CASCADE_HALT on 2026-12-03 with about $914M of liquidations in one hour). Record the passing swap when the pill reads NORMAL or ELEVATED. If it stays CASCADE_HALT, use beat 2b below instead and say so on camera.
2. Fund the demo wallet with Base Sepolia ETH (Arc Studio sidebar, "Get test USDC", or any Base Sepolia faucet) and run Quick-Start step 1 on `/swap` once so a policy is saved.
3. Clear the Inspector so the traces on screen belong to the take.

## Script

| Time | On screen | Say |
|---|---|---|
| 0:00-0:15 | `/radar`, Preset A (WETH) loaded. Point at the safety score (80 on 2026-12-03), the cohort bar and the regime pill. | "AegisGuard reads live CoinMarketCap holder, security and liquidation data before any swap. This is WETH: safety score 80, top-10 holders 3.6%, no flags." |
| 0:15-0:25 | Switch to Preset B (the risky sniper token). Score 21 on 2026-12-03, flag PROXY_UPGRADEABLE. Drag the shock slider. | "This is the risky token: score 21, upgradeable proxy. The slider shows what a price shock does to the score." |
| 0:25-0:45 | `/swap`, Preset A, click swap. Wait for "Confirmed". Open the Inspector. | "A swap needs a fresh attestation signed on the server, valid for 60 seconds. The vault checks it onchain. Here is the confirmed Base Sepolia transaction, and every CoinMarketCap call behind it with the keys redacted." |
| 0:45-1:00 | Preset B, switch on **Bypass UI Pre-Check**, click swap. Show the decoded error. | "Now I bypass the UI on purpose. The page does not stop it: the Solidity contract does. This is a real transaction that reverts with the vault's own error." |
| 1:00-1:20 | `/agent`: the agent was funded and granted a budget beforehand. Click **Run AI Agent Audit & Trade**. Show the four MCP handshake stages, the steps with tool, latency and cache pill, and the call ledger. | "The agent audits over CoinMarketCap's MCP server: five allowlisted read-only tools, server side only. Each step shows its tool, latency and whether it came from cache. It can only spend inside the budget I granted." |
| 1:20-1:30 | Landing page hero strip. | "Four CoinMarketCap data layers, a 60-second attestation, and MCP-powered agents. Testnet only, open source." |

## Beat 2b (only if the regime is CASCADE_HALT during the take)

Replace 0:25-0:45 with: open `/swap`, Preset A, click swap, show the revert for the macro halt and say "the liquidation regime from CoinMarketCap derivatives data just blocked an otherwise clean token. That is CascadeGuard." Then keep beat 4 as is.

## Do not claim

- Anything about mainnet execution: swaps run on Base Sepolia with mock tokens.
- That the risky token can be audited by the agent: it is DEX-only, so the MCP audit halts at the first step. Demo the agent on Preset A.
- Live x402 payments: this project does not use them.
