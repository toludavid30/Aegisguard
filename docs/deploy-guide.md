# Run AegisGuard on your computer, then deploy it

AegisGuard is one Next.js app. The pages and the `/api/*` server routes live in the same project, so a single Vercel deployment hosts both. You do not need a separate server on Render.

The contracts are already deployed on Base Sepolia. You do not redeploy them.

## 1. Get the code

Arc Studio: Code panel, then **Download Code**. Unzip it. (Alternative: use the Integrations menu to push to GitHub, then `git clone` it.)

## 2. Install the tools (once)

- Git: https://git-scm.com/downloads
- Bun (the project's package manager): https://bun.sh (Windows users: use WSL or the PowerShell installer shown on that page)
- Foundry is only needed if you want to run the contract tests (`forge test`): https://book.getfoundry.sh/getting-started/installation

## 3. Configure and run

```
cd aegisguard
bun install
cp .env.example .env.local
```

Fill `.env.local` (this file is git-ignored; never commit it). Minimum to run locally:

| Key | Where it comes from |
|---|---|
| `CMC_PRO_API_KEY` | your CoinMarketCap key |
| `RELAYER_PRIVATE_KEY` | the key whose address is the contracts' relayer (`0xD660404C088Ce48d78871453C89aD60546d6303F`). It must be the same key, or attestations will be rejected onchain. |
| `BASE_SEPOLIA_RPC_URL` | your private RPC endpoint |

Then `bun run dev` and open http://localhost:5173. Use `bun run check` and `bun run test` before pushing.

## 4. Push to GitHub

```
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

Set your real git name and email first (`git config user.name`, `git config user.email`). The commit hook scans for secrets and blocks a commit that contains a key.

## 5. Deploy on Vercel

1. vercel.com, **Add New Project**, import the GitHub repo. Framework: Next.js (auto-detected). Install command `bun install`, build command `bun run build`.
2. Project Settings, Environment Variables. Add these for Production:
   - Required: `CMC_PRO_API_KEY`, `RELAYER_PRIVATE_KEY`, `BASE_SEPOLIA_RPC_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
   - Recommended: `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`, `NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL`
   - Optional: the `CMC_*` budget values, `AGENT_AUDITS_PER_HOUR`, `NEXT_PUBLIC_GITHUB_URL`
   - Do not add: `DEPLOYER_PRIVATE_KEY`, `BASESCAN_API_KEY`, `RELAYER_ADDRESS`, `AEGIS_E2E_VOLATILE_STORES`
3. Redis: create a free database at https://upstash.com (Redis, REST API) and copy its REST URL and token into the two variables above.
4. Deploy. Then, with your production domain known:
   - In the RPC provider, create the second (public) endpoint and allow only that domain plus `http://localhost`.
   - In the WalletConnect project, add the same domain to the allowed list.
   - Redeploy so the public values are picked up.

## 6. Check it

Open the site, connect a wallet on Base Sepolia, run the Preset A swap (confirms) and the Preset B swap (reverts onchain), then run the agent audit.
