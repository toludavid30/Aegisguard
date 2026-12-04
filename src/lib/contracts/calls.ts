import { encodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import type { SwapRequest } from "@/lib/swap/attestation";
import { aegisGuardVaultAbi, agentBudgetGuardAbi, mockErc20Abi } from "./abis";
import { baseSepoliaAddresses } from "./addresses";

/** The contracts the hooks talk to. Throws if a deployment is missing instead of calling the zero address. */
export function deployed(name: "AegisGuardVault" | "AgentBudgetGuard" | "mUSDC" | "MockSwapRouter" | "mWETH" | "mDEGEN" | "CMCRiskVerifier"): Address {
  const address = baseSepoliaAddresses[name];
  if (!address) throw new Error(`${name} is not deployed on Base Sepolia`);
  return address;
}

export interface PolicyInput {
  maxDevSniperBps: number;
  maxTop10Bps: number;
  blockCriticalGoPlus: boolean;
  minSafetyScore: number;
  /** Whole USD. */
  maxMacroLiq1hUsd: bigint;
  /** Whole USD. */
  minPoolLiquidityUsd: bigint;
  /** USDC base units (6 decimals). */
  maxSingleSwapUsd: bigint;
}

/** The demo policy: what the integration script and the agent planner assume. */
export const DEFAULT_POLICY: PolicyInput = {
  maxDevSniperBps: 1_500,
  maxTop10Bps: 4_500,
  blockCriticalGoPlus: true,
  minSafetyScore: 60,
  maxMacroLiq1hUsd: 150_000_000n,
  minPoolLiquidityUsd: 50_000n,
  maxSingleSwapUsd: 1_000_000_000n,
};

/** A write request and the same call's calldata, for replaying a reverted transaction at its block. */
export interface PreparedCall {
  to: Address;
  data: Hex;
}

export function setPolicyRequest(policy: PolicyInput) {
  return { address: deployed("AegisGuardVault"), abi: aegisGuardVaultAbi, functionName: "setPolicy", args: [policy] } as const;
}
export function depositRequest(token: Address, amount: bigint) {
  return { address: deployed("AegisGuardVault"), abi: aegisGuardVaultAbi, functionName: "deposit", args: [token, amount] } as const;
}
export function withdrawRequest(token: Address, amount: bigint) {
  return { address: deployed("AegisGuardVault"), abi: aegisGuardVaultAbi, functionName: "withdraw", args: [token, amount] } as const;
}
export function approveRequest(token: Address, amount: bigint) {
  return { address: token, abi: erc20Abi, functionName: "approve", args: [deployed("AegisGuardVault"), amount] } as const;
}
export function grantRequest(input: { agent: Address; token: Address; totalBudget: bigint; maxPerTx: bigint; durationSec: bigint }) {
  return {
    address: deployed("AgentBudgetGuard"),
    abi: agentBudgetGuardAbi,
    functionName: "grantAgentBudget",
    args: [input.agent, input.token, input.totalBudget, input.maxPerTx, input.durationSec],
  } as const;
}
export function revokeRequest(agent: Address) {
  return { address: deployed("AgentBudgetGuard"), abi: agentBudgetGuardAbi, functionName: "revokeAgentBudget", args: [agent] } as const;
}
export function protectedSwapRequest(request: SwapRequest) {
  return {
    address: deployed("AegisGuardVault"),
    abi: aegisGuardVaultAbi,
    functionName: "executeProtectedSwap",
    args: [request.params, request.attestation, request.signature],
  } as const;
}

/** `AgentBudgetGuard.executeAgentSwap`: the agent wallet calls this; `owner` is whose funds and policy apply. */
export function executeAgentSwapRequest(owner: Address, request: SwapRequest) {
  return {
    address: deployed("AgentBudgetGuard"),
    abi: agentBudgetGuardAbi,
    functionName: "executeAgentSwap",
    args: [owner, request.params, request.attestation, request.signature],
  } as const;
}
/** The mock tokens have an open `mint`, so this is the testnet faucet. */
export function mintRequest(token: Address, to: Address, amount: bigint) {
  return { address: token, abi: mockErc20Abi, functionName: "mint", args: [to, amount] } as const;
}

type Encodable = Parameters<typeof encodeFunctionData>[0];

export function calldataOf(request: { address: Address } & Record<string, unknown>): PreparedCall {
  return { to: request.address, data: encodeFunctionData(request as unknown as Encodable) };
}
