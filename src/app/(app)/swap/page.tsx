import type { Metadata } from "next";
import { SwapScreen } from "@/components/swap/SwapScreen";

export const metadata: Metadata = {
  title: "Protected Swap | AegisGuard",
  description: "Swap with a fresh signed risk attestation and watch the vault block a risky token onchain.",
};

export default function SwapPage() {
  return <SwapScreen />;
}
