/**
 * Live parity check (Task 2.5c). Signs a fresh attestation with the real relayer key and asks the DEPLOYED
 * CMCRiskVerifier on Base Sepolia to (1) return the same digest, (2) accept the signature, and (3) reject a
 * tampered copy. Read-only: it uses eth_call, so no gas is spent and no nonce is consumed.
 *
 *   bun run parity:onchain
 *
 * Prints addresses, digests and pass/fail only. It never prints a key or the RPC URL.
 */
import { BaseError, ContractFunctionRevertedError, createPublicClient, http, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { cmcRiskVerifierAbi } from "../src/lib/contracts/abis";
import { baseSepoliaAddresses } from "../src/lib/contracts/addresses";
import { getServerEnv } from "../src/lib/env";
import { attestationDomain, hashAttestation, type RiskAttestationMessage } from "../src/lib/risk/eip712";
import { createAttestationSigner, epochSeconds } from "../src/lib/risk/signer";

const verifier = baseSepoliaAddresses.CMCRiskVerifier;
const vault = baseSepoliaAddresses.AegisGuardVault;
const tokenOut = baseSepoliaAddresses.mWETH;
if (!verifier || !vault || !tokenOut) throw new Error("Base Sepolia deployment is missing from addresses.ts");

const env = getServerEnv();
const client = createPublicClient({ chain: baseSepolia, transport: http(env.BASE_SEPOLIA_RPC_URL) });
const signer = createAttestationSigner(env.RELAYER_PRIVATE_KEY as Hex);
const domain = attestationDomain(baseSepolia.id, verifier);

const user = "0x2222222222222222222222222222222222222222" as const;
const nonce = await client.readContract({ address: verifier, abi: cmcRiskVerifierAbi, functionName: "nonces", args: [user] });
const message: RiskAttestationMessage = {
  user,
  tokenOut,
  devSniperBps: 0,
  top10Bps: 408,
  criticalRiskFlags: 0,
  safetyScore: 100,
  macroLiq1hUsd: 22_778_166n,
  poolLiquidityUsd: 94_679_638n,
  issuedAt: epochSeconds(),
  nonce,
};

let failures = 0;
function check(label: string, ok: boolean, detail = ""): void {
  if (!ok) failures += 1;
  process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  ${detail}` : ""}\n`);
}

const trustedRelayer = await client.readContract({ address: verifier, abi: cmcRiskVerifierAbi, functionName: "trustedRelayer" });
check("deployed trustedRelayer equals the signing key's address", trustedRelayer === signer.address, signer.address);

const localDigest = hashAttestation(domain, message);
const chainDigest = await client.readContract({
  address: verifier,
  abi: cmcRiskVerifierAbi,
  functionName: "hashAttestation",
  args: [message],
});
check("viem digest equals CMCRiskVerifier.hashAttestation on Base Sepolia", localDigest === chainDigest, localDigest);

const { signature } = await signer.sign(domain, message);
try {
  await client.simulateContract({
    address: verifier,
    abi: cmcRiskVerifierAbi,
    functionName: "verifyAndConsume",
    args: [message, signature],
    account: vault, // only an allowlisted consumer (the vault) may call
  });
  check("verifyAndConsume accepts the relayer signature (eth_call as the vault)", true);
} catch (error) {
  check("verifyAndConsume accepts the relayer signature (eth_call as the vault)", false, (error as Error).message.split("\n")[0]);
}

try {
  await client.simulateContract({
    address: verifier,
    abi: cmcRiskVerifierAbi,
    functionName: "verifyAndConsume",
    args: [{ ...message, safetyScore: 99 }, signature],
    account: vault,
  });
  check("a tampered attestation is rejected", false, "it was accepted");
} catch (error) {
  const reverted = error instanceof BaseError ? error.walk((cause) => cause instanceof ContractFunctionRevertedError) : undefined;
  const decoded = reverted instanceof ContractFunctionRevertedError ? (reverted.data?.errorName ?? "unknown") : "unknown";
  check("a tampered attestation is rejected", decoded === "InvalidRelayerSignature", decoded);
}

process.exit(failures === 0 ? 0 : 1);
