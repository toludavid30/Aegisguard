"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

export type LandingModal = "menu" | "quickstart" | "matrix" | null;

interface LandingValue {
  /** True once the boot curtain has finished (immediately for reduced motion or a repeat visit). */
  ready: boolean;
  setReady: () => void;
  modal: LandingModal;
  open: (modal: Exclude<LandingModal, null>) => void;
  close: () => void;
}

const Context = createContext<LandingValue | null>(null);

export function LandingProvider({ children }: { children: ReactNode }) {
  const [ready, setReadyState] = useState(false);
  const [modal, setModal] = useState<LandingModal>(null);
  const setReady = useCallback(() => setReadyState(true), []);
  const open = useCallback((next: Exclude<LandingModal, null>) => setModal(next), []);
  const close = useCallback(() => setModal(null), []);
  const value = useMemo(() => ({ ready, setReady, modal, open, close }), [ready, setReady, modal, open, close]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLanding(): LandingValue {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("useLanding must be used inside <LandingProvider>");
  return ctx;
}
