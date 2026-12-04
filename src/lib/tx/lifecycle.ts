import type { Hex } from "viem";
import type { DecodedContractError } from "@/lib/contracts/decodeContractError";

/** The five UI states every contract write must handle (rules.md §6.3), with `confirmed` and `reverted` as the two ends. */
export type TxStatus = "idle" | "attesting" | "awaiting_wallet" | "confirming_onchain" | "confirmed" | "reverted";

export interface TxState {
  status: TxStatus;
  txHash?: Hex;
  /** Set when `reverted`: the decoded custom error, with the actual and the limit. */
  error?: DecodedContractError;
  /** True when the revert came from the pre-check simulation, before any wallet prompt. */
  preCheck?: boolean;
  /** Set when the flow stopped without a revert (wallet rejection, network failure). The status is back to `idle`. */
  notice?: string;
  blockNumber?: bigint;
}

export type TxEvent =
  | { type: "START" }
  | { type: "ATTESTED" }
  | { type: "WALLET_SIGNED"; hash: Hex }
  | { type: "CONFIRMED"; blockNumber: bigint }
  | { type: "REVERTED"; error: DecodedContractError; hash?: Hex; preCheck?: boolean }
  | { type: "STOPPED"; notice: string }
  | { type: "RESET" };

export const IDLE: TxState = { status: "idle" };

/** Which statuses may follow which. Anything else is ignored, so a late event can never move the machine backwards. */
const NEXT: Record<TxEvent["type"], readonly TxStatus[]> = {
  START: ["idle", "confirmed", "reverted"],
  ATTESTED: ["attesting"],
  WALLET_SIGNED: ["awaiting_wallet"],
  CONFIRMED: ["confirming_onchain"],
  REVERTED: ["attesting", "awaiting_wallet", "confirming_onchain"],
  STOPPED: ["attesting", "awaiting_wallet", "confirming_onchain"],
  RESET: ["idle", "attesting", "awaiting_wallet", "confirming_onchain", "confirmed", "reverted"],
};

export function txReducer(state: TxState, event: TxEvent): TxState {
  if (!NEXT[event.type].includes(state.status)) return state;
  switch (event.type) {
    case "START":
      return { status: "attesting" };
    case "ATTESTED":
      return { status: "awaiting_wallet" };
    case "WALLET_SIGNED":
      return { status: "confirming_onchain", txHash: event.hash };
    case "CONFIRMED":
      return { status: "confirmed", ...(state.txHash ? { txHash: state.txHash } : {}), blockNumber: event.blockNumber };
    case "REVERTED": {
      const hash = event.hash ?? state.txHash;
      return { status: "reverted", error: event.error, ...(hash ? { txHash: hash } : {}), ...(event.preCheck ? { preCheck: true } : {}) };
    }
    case "STOPPED":
      return { status: "idle", notice: event.notice };
    case "RESET":
      return IDLE;
  }
}

export function isBusy(status: TxStatus): boolean {
  return status === "attesting" || status === "awaiting_wallet" || status === "confirming_onchain";
}

/** Plain-language status line for the CTA area. Always text, never colour alone. */
export const STATUS_COPY: Record<TxStatus, string> = {
  idle: "Ready",
  attesting: "Fetching a fresh risk attestation",
  awaiting_wallet: "Confirm in your wallet",
  confirming_onchain: "Waiting for confirmation on Base",
  confirmed: "Confirmed on-chain",
  reverted: "Blocked on-chain",
};
