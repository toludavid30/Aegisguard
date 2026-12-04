import type { BrowserContext } from "@playwright/test";
import { createPublicClient, createWalletClient, hexToBigInt, http, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

/**
 * A scripted EIP-1193 wallet for end-to-end runs. The page sees `window.ethereum`; every signature is made here in
 * Node with a test key and every transaction goes to the real Base Sepolia RPC, so the chain behaviour is real.
 */
export async function installTestWallet(context: BrowserContext, options: { privateKey: Hex; rpcUrl: string }) {
  const account = privateKeyToAccount(options.privateKey);
  const transport = http(options.rpcUrl);
  const wallet = createWalletClient({ account, chain: baseSepolia, transport });
  const rpc = createPublicClient({ chain: baseSepolia, transport });
  let chainId: number = baseSepolia.id;
  const sent: Hex[] = [];

  await context.exposeFunction("__aegisRpc", async (method: string, params: unknown[] = []): Promise<unknown> => {
    switch (method) {
      case "eth_requestAccounts":
      case "eth_accounts":
        return [account.address];
      case "eth_chainId":
        return toHex(chainId);
      case "net_version":
        return String(chainId);
      case "wallet_switchEthereumChain":
        chainId = Number((params[0] as { chainId: string }).chainId);
        return null;
      case "wallet_addEthereumChain":
      case "wallet_requestPermissions":
        return null;
      case "eth_sendTransaction": {
        const tx = params[0] as { to: `0x${string}`; data?: Hex; value?: Hex; gas?: Hex };
        const hash = await wallet.sendTransaction({
          to: tx.to,
          data: tx.data,
          value: tx.value ? hexToBigInt(tx.value) : undefined,
          gas: tx.gas ? hexToBigInt(tx.gas) : undefined,
        });
        sent.push(hash);
        return hash;
      }
      case "personal_sign":
        return account.signMessage({ message: { raw: params[0] as Hex } });
      case "eth_signTypedData_v4": {
        const typed = JSON.parse(params[1] as string) as { domain: Record<string, unknown>; types: Record<string, { name: string; type: string }[]>; primaryType: string; message: Record<string, unknown> };
        const { EIP712Domain: _domain, ...types } = typed.types;
        void _domain;
        return account.signTypedData({ domain: typed.domain, types, primaryType: typed.primaryType, message: typed.message } as never);
      }
      default:
        return rpc.request({ method, params } as never);
    }
  });

  await context.addInitScript(() => {
    const listeners: Record<string, ((...args: unknown[]) => void)[]> = {};
    const provider = {
      isMetaMask: true,
      request: ({ method, params }: { method: string; params?: unknown[] }) => (window as unknown as { __aegisRpc: (m: string, p?: unknown[]) => Promise<unknown> }).__aegisRpc(method, params),
      on: (event: string, handler: (...args: unknown[]) => void) => void (listeners[event] ??= []).push(handler),
      removeListener: (event: string, handler: (...args: unknown[]) => void) => void (listeners[event] = (listeners[event] ?? []).filter((h) => h !== handler)),
    };
    Object.defineProperty(window, "ethereum", { value: provider, configurable: true });
  });

  return { address: account.address, sentTransactions: () => [...sent] };
}
