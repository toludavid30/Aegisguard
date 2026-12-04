import { RECEIPT_POLL_MS } from "@/lib/contracts/transport";
import type { Address, Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { calldataOf, executeAgentSwapRequest } from "@/lib/contracts/calls";
import { fetchAttestation } from "@/lib/swap/attestClient";
import type { SwapDeps } from "@/lib/swap/runProtectedSwap";
import type { Receipt } from "@/lib/tx/runWrite";
import type { DecodedContractError } from "@/lib/contracts/decodeContractError";

/** Gas for a deliberately forced agent swap: enough for the guard and vault to run their checks and revert onchain. */
export const AGENT_FORCED_GAS = 900_000n;

/** The slice of viem clients this needs, so tests can supply fakes and the real clients satisfy it. */
export interface AgentChain {
  simulateContract(args: Record<string, unknown>): Promise<unknown>;
  call(args: { account: Address; to: Address; data: Hex; blockNumber: bigint }): Promise<unknown>;
  waitForTransactionReceipt(args: { hash: Hex; pollingInterval?: number }): Promise<{ status: "success" | "reverted"; blockNumber: bigint }>;
}
export interface AgentSigner {
  writeContract(args: Record<string, unknown>): Promise<Hex>;
}

export interface AgentSwapOptions {
  owner: Address;
  agent: { address: Address; account: PrivateKeyAccount };
  chain: AgentChain;
  signer: AgentSigner;
  fetchImpl: typeof fetch;
  nowSec: () => bigint;
  onSimulation?: (result: DecodedContractError | null) => void;
}

/**
 * Dependencies for `runProtectedSwap` when the AGENT is the sender: the attestation is for the owner (the vault checks
 * `att.user == owner`), the transaction is simulated and sent from the agent's address, and it is signed here in the
 * browser by the agent's own account. The only thing that goes to the server is `{ user, tokenOut }` for the attestation.
 */
export function buildAgentSwapDeps(options: AgentSwapOptions): SwapDeps {
  const { owner, agent, chain, signer } = options;
  return {
    fetchAttestation: (input) => fetchAttestation({ user: owner, tokenOut: input.tokenOut }, options.fetchImpl),
    simulate: async (request) => {
      await chain.simulateContract({ ...executeAgentSwapRequest(owner, request), account: agent.address });
    },
    send: (request, { forceGas }) =>
      signer.writeContract({ ...executeAgentSwapRequest(owner, request), account: agent.account, ...(forceGas ? { gas: AGENT_FORCED_GAS } : {}) }),
    waitForReceipt: (hash): Promise<Receipt> => chain.waitForTransactionReceipt({ hash, pollingInterval: RECEIPT_POLL_MS }),
    replay: async (request, _user, blockNumber) => {
      const { to, data } = calldataOf(executeAgentSwapRequest(owner, request));
      await chain.call({ account: agent.address, to, data, blockNumber });
    },
    nowSec: options.nowSec,
    ...(options.onSimulation ? { onSimulation: options.onSimulation } : {}),
  };
}
