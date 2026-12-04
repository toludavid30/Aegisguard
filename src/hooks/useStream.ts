"use client";

import { useEffect, useReducer } from "react";
import { StreamClient, type CohortStreamEvent, type ConnectionStatus, type Hello, type LiquidityStreamEvent, type StreamEvent } from "@/lib/stream/client";

export const MAX_EVENTS = 50;

export interface StreamState {
  connection: ConnectionStatus;
  /** Latest hello from the server: transport (`ws` or `poll`) and the upstream state. */
  hello: Hello | null;
  /** Where live data is really coming from now: the latest status event that reported `live`. Null until one has. */
  transport: "ws" | "poll" | null;
  /** Newest first, capped. */
  events: StreamEvent[];
  /** Latest cohort reading per token symbol. */
  cohort: Record<string, CohortStreamEvent>;
  /** Liquidity alerts, newest first, capped. */
  alerts: LiquidityStreamEvent[];
  lagged: number;
  invalid: number;
}

export type StreamAction =
  | { type: "status"; status: ConnectionStatus }
  | { type: "hello"; hello: Hello }
  | { type: "event"; event: StreamEvent }
  | { type: "lag"; dropped: number }
  | { type: "invalid" };

export const INITIAL_STREAM: StreamState = { connection: "connecting", hello: null, transport: null, events: [], cohort: {}, alerts: [], lagged: 0, invalid: 0 };

export function streamReducer(state: StreamState, action: StreamAction): StreamState {
  switch (action.type) {
    case "status":
      return { ...state, connection: action.status };
    case "hello":
      return { ...state, hello: action.hello };
    case "lag":
      return { ...state, lagged: state.lagged + action.dropped };
    case "invalid":
      return { ...state, invalid: state.invalid + 1 };
    case "event": {
      const { event } = action;
      const events = [event, ...state.events].slice(0, MAX_EVENTS);
      if (event.kind === "status") return { ...state, events, transport: event.state === "live" ? event.source : state.transport };
      if (event.kind === "cohort") return { ...state, events, cohort: { ...state.cohort, [event.symbol]: event } };
      if (event.kind === "liquidity" && event.alert) return { ...state, events, alerts: [event, ...state.alerts].slice(0, MAX_EVENTS) };
      return { ...state, events };
    }
  }
}

/** Live holder-cohort and liquidity updates from `/api/stream`, with automatic reconnect and backoff. */
export function useStream(enabled = true): StreamState {
  const [state, dispatch] = useReducer(streamReducer, INITIAL_STREAM);
  useEffect(() => {
    if (!enabled) return;
    const client = new StreamClient({
      onEvent: (event) => dispatch({ type: "event", event }),
      onHello: (hello) => dispatch({ type: "hello", hello }),
      onStatus: (status) => dispatch({ type: "status", status }),
      onLag: (dropped) => dispatch({ type: "lag", dropped }),
      onInvalid: () => dispatch({ type: "invalid" }),
    });
    client.start();
    return () => client.close();
  }, [enabled]);
  return state;
}
