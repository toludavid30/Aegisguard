// Deployed contract addresses. Record each address and its Basescan URL here after every deployment
// (rules.md §8.3), and mirror them in README.md and agents_files/memory.md.

export type ContractName =
  | "CMCRiskVerifier"
  | "AegisGuardVault"
  | "AgentBudgetGuard"
  | "MockSwapRouter"
  | "mUSDC"
  | "mWETH"
  | "mDEGEN";

export type DeployedAddresses = Readonly<Partial<Record<ContractName, `0x${string}`>>>;

export const BASE_SEPOLIA_CHAIN_ID = 84532;
export const BASESCAN_SEPOLIA_URL = "https://sepolia.basescan.org";

/** Base Sepolia deployments (deployed 2026-11-28, all verified on Basescan). */
export const baseSepoliaAddresses: DeployedAddresses = {
  mUSDC: "0x94D46FF90AC87D62F95c432d0f3f7BFA6BB454De",
  mWETH: "0x7fADd8646CCfC81C8034CE01F59440884de76196",
  mDEGEN: "0x94D72d05a61F7dB3aFCFD4acf3cCe8cbCDAca8a7",
  MockSwapRouter: "0x1205cF589f91929C49634bB7165362BeC97EFbc2",
  CMCRiskVerifier: "0xbE1a1c02f6373EA63392A6d6E27917F5ea6C4264",
  AegisGuardVault: "0x9CE69b014Cb545f87543E2Bb92F8Dd49c70A2062",
  AgentBudgetGuard: "0x1850F2EDe7979909455641565E963516fA8F0684",
};

export function basescanAddressUrl(address: `0x${string}`): string {
  return `${BASESCAN_SEPOLIA_URL}/address/${address}`;
}
