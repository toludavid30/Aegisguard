import { baseSepolia } from "viem/chains";

/** The app executes on Base Sepolia only. Base Mainnet appears solely as a label for where CoinMarketCap data comes from. */
export const EXECUTION_CHAIN = baseSepolia;
export const SUPPORTED_CHAINS = [baseSepolia] as const;
export const SUPPORTED_CHAIN_IDS: readonly number[] = SUPPORTED_CHAINS.map((chain) => chain.id);

export function chainLabel(chainId: number): string {
  return SUPPORTED_CHAINS.find((chain) => chain.id === chainId)?.name ?? `chain ${chainId}`;
}

/** Wallet connection is reported against the chain the action needs, not just "a supported chain". */
export function isWrongChain(connectedChainId: number | undefined, requiredChainId: number): boolean {
  return connectedChainId !== undefined && connectedChainId !== requiredChainId;
}
