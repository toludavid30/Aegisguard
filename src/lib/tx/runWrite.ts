import type { Hex } from "viem";
import { decodeContractError, type DecodedContractError } from "@/lib/contracts/decodeContractError";
import type { TxEvent } from "./lifecycle";

export interface Receipt {
  status: "success" | "reverted";
  blockNumber: bigint;
}

export interface SettleDeps {
  /** Opens the wallet and returns the transaction hash. */
  send(): Promise<Hex>;
  waitForReceipt(hash: Hex): Promise<Receipt>;
  /** Replays the transaction at its block to recover the revert data. Throws with the revert. */
  replay(blockNumber: bigint): Promise<void>;
}

type Dispatch = (event: TxEvent) => void;

function isWalletRejection(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /user rejected|user denied|rejected the request|UserRejectedRequestError/i.test(text);
}

export function revertOf(error: unknown): DecodedContractError | null {
  const decoded = decodeContractError(error);
  return decoded.kind === "custom" || decoded.kind === "panic" || decoded.kind === "standard" ? decoded : null;
}

/**
 * The shared tail of every write: wallet prompt, confirmation, and (on a revert) a replay at the same block to read
 * the exact custom error. Expects the machine to be in `awaiting_wallet`.
 */
export async function submitAndSettle(deps: SettleDeps, dispatch: Dispatch): Promise<void> {
  let hash: Hex;
  try {
    hash = await deps.send();
  } catch (error) {
    if (isWalletRejection(error)) {
      dispatch({ type: "STOPPED", notice: "You rejected the request in your wallet." });
      return;
    }
    const decoded = revertOf(error);
    if (decoded) dispatch({ type: "REVERTED", error: decoded });
    else dispatch({ type: "STOPPED", notice: error instanceof Error ? error.message : "The wallet request failed." });
    return;
  }
  dispatch({ type: "WALLET_SIGNED", hash });

  let receipt: Receipt;
  try {
    receipt = await deps.waitForReceipt(hash);
  } catch (error) {
    dispatch({ type: "STOPPED", notice: error instanceof Error ? error.message : "Could not read the transaction receipt." });
    return;
  }
  if (receipt.status === "success") {
    dispatch({ type: "CONFIRMED", blockNumber: receipt.blockNumber });
    return;
  }
  try {
    await deps.replay(receipt.blockNumber);
    dispatch({ type: "REVERTED", hash, error: decodeContractError(new Error("The transaction reverted on-chain")) });
  } catch (error) {
    dispatch({ type: "REVERTED", hash, error: decodeContractError(error) });
  }
}

/** A plain contract write (no attestation): START, straight to the wallet, then settle. */
export async function runWrite(deps: SettleDeps, dispatch: Dispatch): Promise<void> {
  dispatch({ type: "START" });
  dispatch({ type: "ATTESTED" });
  await submitAndSettle(deps, dispatch);
}
