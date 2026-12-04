"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useInspector } from "@/components/inspector/InspectorProvider";
import { currentData, type FetchState, IDLE, networkFailure, resolveFetch } from "@/lib/radar/fetchState";
import { radarResponseSchema, regimeResponseSchema, type RadarResponse, type RegimeResponse } from "@/lib/radar/schema";

export const REGIME_POLL_MS = 15_000;

/** Loads `/api/radar` for one token symbol or address. A newer request always wins over an older one. */
export function useRadar() {
  const { apiFetch } = useInspector();
  const [state, setState] = useState<FetchState<RadarResponse>>(IDLE);
  const latest = useRef(0);
  const dataRef = useRef<RadarResponse | null>(null);
  dataRef.current = currentData(state);

  const load = useCallback(
    async (token: string) => {
      const id = ++latest.current;
      setState({ status: "loading", previous: dataRef.current });
      try {
        const result = await apiFetch(`/api/radar?token=${encodeURIComponent(token)}`);
        if (id !== latest.current) return;
        setState(resolveFetch(result, radarResponseSchema, dataRef.current));
      } catch {
        if (id === latest.current) setState(networkFailure(dataRef.current));
      }
    },
    [apiFetch],
  );

  return { state, load, data: currentData(state) };
}

/** Live macro regime, refreshed every 15 seconds while the tab is visible. */
export function useRegime() {
  const { apiFetch } = useInspector();
  const [state, setState] = useState<FetchState<RegimeResponse>>({ status: "loading", previous: null });
  const dataRef = useRef<RegimeResponse | null>(null);
  dataRef.current = currentData(state);

  const refresh = useCallback(async () => {
    try {
      const result = await apiFetch("/api/regime");
      setState(resolveFetch(result, regimeResponseSchema, dataRef.current));
    } catch {
      setState(networkFailure(dataRef.current));
    }
  }, [apiFetch]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, REGIME_POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  return { state, refresh, data: currentData(state) };
}
