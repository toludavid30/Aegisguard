import { decodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { aegisGuardVaultAbi, agentBudgetGuardAbi, mockErc20Abi } from "./abis";
import { baseSepoliaAddresses } from "./addresses";
import { approveRequest, calldataOf, DEFAULT_POLICY, depositRequest, executeAgentSwapRequest, grantRequest, mintRequest, protectedSwapRequest, revokeRequest, setPolicyRequest, withdrawRequest } from "./calls";

const USER = "0x1111111111111111111111111111111111111111" as Address;
const USDC = baseSepoliaAddresses.mUSDC as Address;
const VAULT = baseSepoliaAddresses.AegisGuardVault as Address;
const GUARD = baseSepoliaAddresses.AgentBudgetGuard as Address;

describe("contract call builders", () => {
  it("target the deployed contracts with bigint amounts", () => {
    expect(setPolicyRequest(DEFAULT_POLICY).address).toBe(VAULT);
    expect(depositRequest(USDC, 5n).args).toEqual([USDC, 5n]);
    expect(withdrawRequest(USDC, 5n).functionName).toBe("withdraw");
    expect(approveRequest(USDC, 5n)).toMatchObject({ address: USDC, args: [VAULT, 5n] });
    expect(revokeRequest(USER).address).toBe(GUARD);
  });

  it("the default policy uses whole-dollar and USDC base units, never floats", () => {
    for (const value of Object.values(DEFAULT_POLICY)) expect(typeof value === "boolean" || Number.isInteger(value) || typeof value === "bigint").toBe(true);
    expect(DEFAULT_POLICY.maxSingleSwapUsd).toBe(1_000n * 10n ** 6n);
  });

  it("encode calldata that decodes back to the same call", () => {
    const policy = decodeFunctionData({ abi: aegisGuardVaultAbi, data: calldataOf(setPolicyRequest(DEFAULT_POLICY)).data });
    expect(policy.functionName).toBe("setPolicy");
    expect(policy.args?.[0]).toMatchObject({ maxTop10Bps: 4500, blockCriticalGoPlus: true, maxSingleSwapUsd: 1_000_000_000n });

    const deposit = decodeFunctionData({ abi: aegisGuardVaultAbi, data: calldataOf(depositRequest(USDC, 42n)).data });
    expect(deposit).toMatchObject({ functionName: "deposit", args: [USDC, 42n] });

    const approve = decodeFunctionData({ abi: erc20Abi, data: calldataOf(approveRequest(USDC, 9n)).data });
    expect(approve).toMatchObject({ functionName: "approve", args: [VAULT, 9n] });

    const grant = decodeFunctionData({ abi: agentBudgetGuardAbi, data: calldataOf(grantRequest({ agent: USER, token: USDC, totalBudget: 5_000_000n, maxPerTx: 1_000_000n, durationSec: 3600n })).data });
    expect(grant).toMatchObject({ functionName: "grantAgentBudget", args: [USER, USDC, 5_000_000n, 1_000_000n, 3600n] });
  });

  it("builds the protected swap from a signed attestation", () => {
    const request = protectedSwapRequest({
      params: { tokenIn: USDC, tokenOut: baseSepoliaAddresses.mWETH as Address, amountIn: 100n, minAmountOut: 0n, deadline: 99n },
      attestation: { user: USER, tokenOut: baseSepoliaAddresses.mWETH as Address, devSniperBps: 0, top10Bps: 408, criticalRiskFlags: 0, safetyScore: 100, macroLiq1hUsd: 1n, poolLiquidityUsd: 2n, issuedAt: 3n, nonce: 4n },
      signature: "0x1234",
    });
    const decoded = decodeFunctionData({ abi: aegisGuardVaultAbi, data: calldataOf(request).data });
    expect(decoded.functionName).toBe("executeProtectedSwap");
    expect(decoded.args?.[1]).toMatchObject({ nonce: 4n, safetyScore: 100 });
  });

  it("builds the agent swap with the owner first, and the mint faucet call", () => {
    const swap = {
      params: { tokenIn: USDC, tokenOut: baseSepoliaAddresses.mWETH as Address, amountIn: 100n, minAmountOut: 0n, deadline: 99n },
      attestation: { user: USER, tokenOut: baseSepoliaAddresses.mWETH as Address, devSniperBps: 0, top10Bps: 408, criticalRiskFlags: 0, safetyScore: 100, macroLiq1hUsd: 1n, poolLiquidityUsd: 2n, issuedAt: 3n, nonce: 4n },
      signature: "0x1234" as Hex,
    };
    const agent = decodeFunctionData({ abi: agentBudgetGuardAbi, data: calldataOf(executeAgentSwapRequest(USER, swap)).data });
    expect(agent.functionName).toBe("executeAgentSwap");
    expect(agent.args?.[0]).toBe(USER);
    expect(agent.args?.[1]).toMatchObject({ amountIn: 100n });
    expect(calldataOf(executeAgentSwapRequest(USER, swap)).to).toBe(baseSepoliaAddresses.AgentBudgetGuard);

    const mint = decodeFunctionData({ abi: mockErc20Abi, data: calldataOf(mintRequest(USDC, USER, 1_000_000_000n)).data });
    expect(mint).toMatchObject({ functionName: "mint", args: [USER, 1_000_000_000n] });
  });
});
