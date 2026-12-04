import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import { coinbaseWallet, injectedWallet, metaMaskWallet, rainbowWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import { cookieStorage, createConfig, createStorage } from "wagmi";
import { baseSepolia } from "wagmi/chains";
import { executionTransport, RECEIPT_POLL_MS } from "./transport";

export const APP_NAME = "AegisGuard";

export interface WagmiEnv {
  walletConnectProjectId?: string | undefined;
  baseSepoliaRpcUrl?: string | undefined;
}

/**
 * Only `NEXT_PUBLIC_` values are read here: this module runs in the browser, so it can never see a secret.
 * NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL is public by design: it must be a separate, origin-allowlisted, low-rate key with no
 * write-privileged features, never the private BASE_SEPOLIA_RPC_URL the server uses.
 */
export function readPublicEnv(): WagmiEnv {
  return {
    walletConnectProjectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || undefined,
    baseSepoliaRpcUrl: process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || undefined,
  };
}

/**
 * Base Sepolia only, RainbowKit wallets including Coinbase Smart Wallet. SSR-safe: cookie
 * storage plus `ssr: true`, so the server render and the first client render agree. WalletConnect wallets are listed
 * only when a project id exists; without one they would fail at connect time.
 */
export function createWagmiConfig(env: WagmiEnv = readPublicEnv()) {
  const recommended = [coinbaseWallet, metaMaskWallet, injectedWallet];
  const more = env.walletConnectProjectId ? [rainbowWallet, walletConnectWallet] : [];
  const connectors = connectorsForWallets(
    [
      { groupName: "Recommended", wallets: recommended },
      ...(more.length > 0 ? [{ groupName: "More", wallets: more }] : []),
    ],
    { appName: APP_NAME, projectId: env.walletConnectProjectId ?? "unset" },
  );

  return createConfig({
    chains: [baseSepolia],
    connectors,
    ssr: true,
    storage: createStorage({ storage: cookieStorage }),
    pollingInterval: RECEIPT_POLL_MS,
    transports: {
      [baseSepolia.id]: executionTransport(env.baseSepoliaRpcUrl),
    },
  });
}

export type AppWagmiConfig = ReturnType<typeof createWagmiConfig>;
