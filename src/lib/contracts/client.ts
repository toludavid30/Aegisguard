import "server-only";
import { createPublicClient, type Address } from "viem";
import { baseSepolia } from "viem/chains";
import { getServerEnv } from "@/lib/env";
import { cmcRiskVerifierAbi } from "./abis";
import { baseSepoliaAddresses } from "./addresses";
import { executionTransport } from "./transport";

function makeExecutionClient() {
  return createPublicClient({ chain: baseSepolia, transport: executionTransport(getServerEnv().BASE_SEPOLIA_RPC_URL) });
}

export type ExecutionPublicClient = ReturnType<typeof makeExecutionClient>;

let cached: ExecutionPublicClient | undefined;

/** Read-only Base Sepolia client (the execution chain). The RPC URL comes from `BASE_SEPOLIA_RPC_URL`. */
export function getExecutionPublicClient(): ExecutionPublicClient {
  cached ??= makeExecutionClient();
  return cached;
}

export function getVerifierAddress(): Address {
  const address = baseSepoliaAddresses.CMCRiskVerifier;
  if (!address) throw new Error("CMCRiskVerifier is not deployed on Base Sepolia");
  return address;
}

/** The user's next attestation nonce, read on-chain (D4): the server never tracks nonces itself. */
export async function readUserNonce(
  client: Pick<ExecutionPublicClient, "readContract">,
  user: Address,
  verifier: Address = getVerifierAddress(),
): Promise<bigint> {
  return client.readContract({ address: verifier, abi: cmcRiskVerifierAbi, functionName: "nonces", args: [user] });
}
