import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/LandingPage";

export const metadata: Metadata = {
  title: "AegisGuard | Onchain pre-trade firewall for Base",
  description: "Live CoinMarketCap risk data becomes short-lived signed attestations that make unsafe swaps revert onchain, and caps what AI agents can spend.",
};

export default function HomePage() {
  return <LandingPage />;
}
