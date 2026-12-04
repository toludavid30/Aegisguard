"use client";

import { useEffect } from "react";
import { installShareSync } from "@/lib/share";

/** Mirrors the in-app address into the Arc Studio frame. A no-op outside the frame. */
export function ShareSync() {
  useEffect(() => {
    if (typeof window !== "undefined") installShareSync();
  }, []);
  return null;
}
