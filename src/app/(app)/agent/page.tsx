import type { Metadata } from "next";
import { AgentScreen } from "@/components/agent/AgentScreen";

export const metadata: Metadata = {
  title: "Agent Guardrails | AegisGuard",
  description: "Give an AI agent a bounded, expiring budget and watch it audit with CoinMarketCap MCP data and trade under onchain limits.",
};

export default function AgentPage() {
  return <AgentScreen />;
}
