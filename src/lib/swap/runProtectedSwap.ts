import type { Address, Hex } from "viem";
import type { DecodedContractError } from "@/lib/contracts/decodeContractError";
import type { TxEvent } from "@/lib/tx/lifecycle";
import { revertOf, submitAndSettle, type Receipt } from "@/lib/tx/runWrite";
import { AttestError } from "./attestClient";
import type { AttestResponse, SwapRequest } from "./attestation";

export interface SwapInput {
  user: Address;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  minAmountOut: bigint;
  /** Seconds the swap stays valid for, counted from the moment the attestation is fetched. */
  deadlineSec: bigint;
  /**
   * "Bypass UI Pre-Check (Test Smart Contract Firewall)": simulate first only to show what the vault will say, then send
   * the real signed attestation anyway so the chain itself rejects it.
   */
  bypassPreCheck: boolean;
}

/** Everything the flow touches, injected so the whole state machine is testable without a wallet or a chain. */
export interface SwapDeps {
  fetchAttestation(input: { user: Address; tokenOut: Address }): Promise<AttestResponse>;
  /** Pre-check: throws when the vault would revert. */
  simulate(request: SwapRequest, user: Address): Promise<void>;
  /** Opens the wallet. `forceGas` skips estimation so a doomed transaction is still sent and reverts on-chain. */
  send(request: SwapRequest, options: { forceGas: boolean }): Promise<Hex>;
  waitForReceipt(hash: Hex): Promise<Receipt>;
  /** Replays the transaction at its block to recover the revert data. Throws with the revert. */
  replay(request: SwapRequest, user: Address, blockNumber: bigint): Promise<void>;
  nowSec(): bigint;
  /**
   * Called with what the simulation said when the pre-check is bypassed: the decoded revert the transaction is about
   * to hit, or null when it would pass. Informational only; it never stops the swap.
   */
  onSimulation?(result: DecodedContractError | null): void;
}

type Dispatch = (event: TxEvent) => void;

/**
 * idle -> attesting -> awaiting_wallet -> confirming_onchain -> confirmed | reverted (rules.md §6.3).
 * The attestation is fetched fresh for every attempt, directly before the wallet prompt.
 */
export async function runProtectedSwap(deps: SwapDeps, input: SwapInput, dispatch: Dispatch): Promise<void> {
  dispatch({ type: "START" });

  let attested: AttestResponse;
  try {
    attested = await deps.fetchAttestation({ user: input.user, tokenOut: input.tokenOut });
  } catch (error) {
    const message =
      error instanceof AttestError && error.failClosed
        ? `Risk data is unavailable, so the swap is blocked (fail closed): ${error.message}`
        : error instanceof Error
          ? error.message
          : "Could not fetch an attestation";
    dispatch({ type: "STOPPED", notice: message });
    return;
  }

  const request: SwapRequest = {
    params: {
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      amountIn: input.amountIn,
      minAmountOut: input.minAmountOut,
      deadline: deps.nowSec() + input.deadlineSec,
    },
    attestation: attested.attestation,
    signature: attested.signature,
  };
  dispatch({ type: "ATTESTED" });

  if (input.bypassPreCheck) {
    // Surface the decoded error even though gas estimation would fail, then still send (below).
    try {
      await deps.simulate(request, input.user);
      deps.onSimulation?.(null);
    } catch (error) {
      deps.onSimulation?.(revertOf(error) ?? null);
    }
  } else {
    try {
      await deps.simulate(request, input.user);
    } catch (error) {
      const decoded = revertOf(error);
      if (decoded) dispatch({ type: "REVERTED", error: decoded, preCheck: true });
      else dispatch({ type: "STOPPED", notice: "The pre-check could not run. Nothing was sent." });
      return;
    }
  }

  await submitAndSettle(
    {
      send: () => deps.send(request, { forceGas: input.bypassPreCheck }),
      waitForReceipt: (hash) => deps.waitForReceipt(hash),
      replay: (blockNumber) => deps.replay(request, input.user, blockNumber),
    },
    dispatch,
  );
}
