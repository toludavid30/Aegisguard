import type { ReactNode } from "react";
import { Web3Providers } from "@/components/providers/Web3Providers";

// The wallet stack (wagmi and RainbowKit) is only needed by the three app screens. Keeping it out of the root layout
// leaves the landing page light, which matters for its mobile load time.
export default function AppLayout({ children }: { children: ReactNode }) {
  return <Web3Providers>{children}</Web3Providers>;
}
