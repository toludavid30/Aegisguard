"use client";

import type { ReactNode } from "react";
import { InspectorDrawer } from "@/components/inspector/InspectorDrawer";
import { InspectorProvider } from "@/components/inspector/InspectorProvider";
import { AdaptiveGrid } from "./AdaptiveGrid";
import { LenisProvider } from "./LenisProvider";
import { ShareSync } from "./ShareSync";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <LenisProvider>
      <AdaptiveGrid />
      <ShareSync />
      <InspectorProvider>
        {children}
        <InspectorDrawer />
      </InspectorProvider>
    </LenisProvider>
  );
}
