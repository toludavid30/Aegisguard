import { describe, expect, it } from "vitest";
import { decodeContractError } from "@/lib/contracts/decodeContractError";
import { IDLE, isBusy, txReducer, type TxEvent, type TxState } from "./lifecycle";

const HASH = `0x${"ab".repeat(32)}` as const;
const ERROR = decodeContractError(new Error("x"));

const run = (events: TxEvent[], from: TxState = IDLE) => events.reduce(txReducer, from);

describe("txReducer", () => {
  it("walks the happy path in order", () => {
    const states = [IDLE];
    for (const event of [
      { type: "START" },
      { type: "ATTESTED" },
      { type: "WALLET_SIGNED", hash: HASH },
      { type: "CONFIRMED", blockNumber: 12n },
    ] as TxEvent[]) states.push(txReducer(states.at(-1) as TxState, event));
    expect(states.map((s) => s.status)).toEqual(["idle", "attesting", "awaiting_wallet", "confirming_onchain", "confirmed"]);
    expect(states.at(-1)).toMatchObject({ txHash: HASH, blockNumber: 12n });
  });

  it("ends in reverted with the decoded error from any in-flight state", () => {
    for (const events of [
      [{ type: "START" }],
      [{ type: "START" }, { type: "ATTESTED" }],
      [{ type: "START" }, { type: "ATTESTED" }, { type: "WALLET_SIGNED", hash: HASH }],
    ] as TxEvent[][]) {
      const end = run([...events, { type: "REVERTED", error: ERROR }]);
      expect(end.status).toBe("reverted");
      expect(end.error).toBe(ERROR);
    }
  });

  it("keeps the hash on an on-chain revert and flags a pre-check revert", () => {
    const onChain = run([{ type: "START" }, { type: "ATTESTED" }, { type: "WALLET_SIGNED", hash: HASH }, { type: "REVERTED", error: ERROR }]);
    expect(onChain.txHash).toBe(HASH);
    expect(onChain.preCheck).toBeUndefined();
    const pre = run([{ type: "START" }, { type: "REVERTED", error: ERROR, preCheck: true }]);
    expect(pre.preCheck).toBe(true);
    expect(pre.txHash).toBeUndefined();
  });

  it("returns to idle with a notice when the flow stops without a revert", () => {
    const end = run([{ type: "START" }, { type: "ATTESTED" }, { type: "STOPPED", notice: "You rejected the request" }]);
    expect(end).toEqual({ status: "idle", notice: "You rejected the request" });
  });

  it("ignores events that do not fit the current state", () => {
    expect(txReducer(IDLE, { type: "ATTESTED" })).toBe(IDLE);
    expect(txReducer(IDLE, { type: "CONFIRMED", blockNumber: 1n })).toBe(IDLE);
    const confirmed = run([{ type: "START" }, { type: "ATTESTED" }, { type: "WALLET_SIGNED", hash: HASH }, { type: "CONFIRMED", blockNumber: 1n }]);
    expect(txReducer(confirmed, { type: "REVERTED", error: ERROR })).toBe(confirmed);
    const busy = run([{ type: "START" }]);
    expect(txReducer(busy, { type: "START" })).toBe(busy);
  });

  it("can start again after confirming or reverting, and reset from anywhere", () => {
    const reverted = run([{ type: "START" }, { type: "REVERTED", error: ERROR }]);
    expect(txReducer(reverted, { type: "START" }).status).toBe("attesting");
    expect(txReducer(reverted, { type: "RESET" })).toEqual(IDLE);
    expect(txReducer(run([{ type: "START" }]), { type: "RESET" })).toEqual(IDLE);
  });

  it("reports which statuses are busy", () => {
    expect(["attesting", "awaiting_wallet", "confirming_onchain"].every((s) => isBusy(s as TxState["status"]))).toBe(true);
    expect(["idle", "confirmed", "reverted"].some((s) => isBusy(s as TxState["status"]))).toBe(false);
  });
});
