"use client";

import { useEffect } from "react";
import { applyAdaptiveGrid } from "@/lib/motion/grid";

/** Applies the damped rem scaling above 1920px (design.md §3.2). Renders nothing. */
export function AdaptiveGrid() {
  useEffect(() => applyAdaptiveGrid(document.documentElement, window), []);
  return null;
}
