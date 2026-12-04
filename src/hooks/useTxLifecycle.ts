"use client";

import { useCallback, useReducer } from "react";
import { IDLE, isBusy, txReducer, type TxEvent, type TxState } from "@/lib/tx/lifecycle";

/** State machine for one contract write: idle, attesting, awaiting_wallet, confirming_onchain, confirmed or reverted. */
export function useTxLifecycle(): { state: TxState; dispatch: (event: TxEvent) => void; reset: () => void; busy: boolean } {
  const [state, dispatch] = useReducer(txReducer, IDLE);
  const reset = useCallback(() => dispatch({ type: "RESET" }), []);
  return { state, dispatch, reset, busy: isBusy(state.status) };
}
