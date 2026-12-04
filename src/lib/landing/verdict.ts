import { DEFAULT_POLICY } from "@/lib/contracts/calls";
import { evaluatePreflight, telemetryFrom } from "@/lib/swap/preflight";

type Attested = Parameters<typeof telemetryFrom>[0];

/**
 * One plain sentence for a safety read: the same checks the vault runs, against the default policy, for a 100 USDC swap.
 * Using the real rule set means this never says "passes" for a token the vault would revert.
 */
export function describeVerdict(attested: Attested, failClosed: boolean): { passing: boolean; text: string } {
  if (failClosed) return { passing: false, text: "Fail closed: data unavailable" };
  const result = evaluatePreflight(DEFAULT_POLICY, telemetryFrom(attested), 100_000_000n);
  const breach = result.rows.find((row) => row.status === "BREACH");
  if (!breach) return { passing: true, text: "Passes the default policy" };
  return { passing: false, text: `Breaches ${breach.label.toLowerCase()} (${breach.vaultError})` };
}
