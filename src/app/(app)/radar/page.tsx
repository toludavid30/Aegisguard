import type { Metadata } from "next";
import { RadarScreen } from "@/components/radar/RadarScreen";

export const metadata: Metadata = {
  title: "Risk Radar | AegisGuard",
  description: "Score a Base token with live CoinMarketCap data and set the onchain policy that guards your swaps.",
};

export default function RadarPage() {
  return <RadarScreen />;
}
