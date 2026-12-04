"use client";

import { createContext, useCallback, useContext, useMemo, useReducer, type ReactNode } from "react";
import {
  callCount,
  extractRecordables,
  INITIAL_INSPECTOR_STATE,
  inspectorReducer,
  type InspectorEntry,
  type NewEntry,
} from "@/lib/inspector/store";

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  body: T;
}

interface InspectorContextValue {
  entries: InspectorEntry[];
  open: boolean;
  count: number;
  openDrawer: () => void;
  closeDrawer: () => void;
  clear: () => void;
  record: (entries: NewEntry[]) => void;
  /** Records every trace, proof and digest found in one API response body. */
  recordResponse: (body: unknown) => void;
  recordTx: (label: string, hash: string, chainId: number) => void;
  /** fetch + JSON + record. Does not throw on a non-2xx answer, so screens can render fail-closed diagnostics. */
  apiFetch: <T = unknown>(input: string, init?: RequestInit) => Promise<ApiResult<T>>;
  /** A drop-in `fetch` that records the response in the drawer and hands the untouched response back. */
  recordingFetch: typeof fetch;
}

const InspectorContext = createContext<InspectorContextValue | null>(null);

export function InspectorProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(inspectorReducer, INITIAL_INSPECTOR_STATE);

  const record = useCallback((entries: NewEntry[]) => dispatch({ type: "RECORD", entries, at: Date.now() }), []);
  const recordResponse = useCallback((body: unknown) => record(extractRecordables(body)), [record]);
  const recordTx = useCallback(
    (label: string, hash: string, chainId: number) => record([{ kind: "tx", label, hash, chainId }]),
    [record],
  );

  const apiFetch = useCallback(
    async <T,>(input: string, init?: RequestInit): Promise<ApiResult<T>> => {
      const response = await fetch(input, { cache: "no-store", ...init });
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      recordResponse(body);
      return { ok: response.ok, status: response.status, body: body as T };
    },
    [recordResponse],
  );

  const recordingFetch = useCallback<typeof fetch>(
    async (input, init) => {
      const response = await fetch(input, init);
      response
        .clone()
        .json()
        .then(recordResponse)
        .catch(() => undefined);
      return response;
    },
    [recordResponse],
  );

  const value = useMemo<InspectorContextValue>(
    () => ({
      entries: state.entries,
      open: state.open,
      count: callCount(state),
      openDrawer: () => dispatch({ type: "OPEN" }),
      closeDrawer: () => dispatch({ type: "CLOSE" }),
      clear: () => dispatch({ type: "CLEAR" }),
      record,
      recordResponse,
      recordTx,
      apiFetch,
      recordingFetch,
    }),
    [state, record, recordResponse, recordTx, apiFetch, recordingFetch],
  );

  return <InspectorContext.Provider value={value}>{children}</InspectorContext.Provider>;
}

export function useInspector(): InspectorContextValue {
  const ctx = useContext(InspectorContext);
  if (!ctx) throw new Error("useInspector must be used inside <InspectorProvider>");
  return ctx;
}
