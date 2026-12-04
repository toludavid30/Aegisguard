"use client";

import { useState } from "react";
import { useAccount } from "wagmi";
import { BlockBar, ShieldCheck, RadarPulse } from "@/components/icons";
import { Button } from "@/components/ui/Button";
import { useWriteFlow } from "@/hooks/useWriteFlow";
import { approveRequest, deployed, depositRequest, DEFAULT_POLICY, mintRequest, setPolicyRequest } from "@/lib/contracts/calls";
import { faucetStatus, markFaucetUsed } from "@/lib/swap/faucet";
import { executeQuickStart, FAUCET_AMOUNT, planQuickStart, type QuickStartState, type QuickStepId, type QuickStepStatus } from "@/lib/swap/quickStart";

const LABEL: Record<QuickStepId, string> = {
  mint: "Mint mock USDC",
  approve: "Approve the vault",
  deposit: "Deposit into the vault",
  policy: "Save the default policy",
};

export interface QuickStartProps {
  /** Reads fresh balances at click time, so the plan matches the chain. */
  readState: () => Omit<QuickStartState, "faucetReady"> | undefined;
  onRunPresetA: () => void;
  presetBusy: boolean;
}

/** Two clicks: fund the vault and save a default policy, then run the clean preset. */
export function QuickStart({ readState, onRunPresetA, presetBusy }: QuickStartProps) {
  const { address } = useAccount();
  const flow = useWriteFlow();
  const [statuses, setStatuses] = useState<Partial<Record<QuickStepId, QuickStepStatus>>>({});
  const [message, setMessage] = useState<string>("");
  const [funded, setFunded] = useState(false);
  const [running, setRunning] = useState(false);
  // The click needs fresh balances to plan from, so it stays off until they have loaded.
  const ready = Boolean(address) && readState() !== undefined;

  const fund = async () => {
    const base = readState();
    if (!address || !base) return setMessage("Connect a wallet on Base Sepolia first.");
    const faucetReady = faucetStatus(window.localStorage, address, Date.now()).ready;
    const plan = planQuickStart({ ...base, faucetReady });
    if (plan.blocked) return setMessage(plan.blocked);
    setMessage("");
    setStatuses({});
    setRunning(true);
    const requests: Record<QuickStepId, () => Parameters<typeof flow.run>[0]> = {
      mint: () => mintRequest(deployed("mUSDC"), address, FAUCET_AMOUNT),
      approve: () => approveRequest(deployed("mUSDC"), plan.depositAmount),
      deposit: () => depositRequest(deployed("mUSDC"), plan.depositAmount),
      policy: () => setPolicyRequest(DEFAULT_POLICY),
    };
    const result = await executeQuickStart(
      plan.steps,
      async (step) => {
        const ok = (await flow.run(requests[step]())) === "confirmed";
        if (ok && step === "mint") markFaucetUsed(window.localStorage, address, Date.now());
        return ok;
      },
      (step, status) => setStatuses((prev) => ({ ...prev, [step]: status })),
    );
    setRunning(false);
    if (result.failedAt) setMessage(`Stopped at "${LABEL[result.failedAt]}". Nothing after it was sent. Try again when ready.`);
    else {
      setFunded(true);
      setMessage(plan.steps.length === 0 ? "Already funded with a policy saved. Run Preset A." : "Funded and policy saved. Run Preset A.");
    }
  };

  return (
    <section aria-labelledby="quick-title" className="rounded-card bg-abyss p-[1.5rem] text-ink-on-dark">
      <p className="text-eyebrow uppercase text-jade">Judge Quick-Start</p>
      <h2 id="quick-title" className="mt-[0.25rem] text-[1.25rem] font-medium tracking-tight">
        Two clicks to a verified swap
      </h2>
      <p className="mt-[0.25rem] text-[0.8125rem] text-ink-on-dark-muted text-pretty">
        Click 1 mints mock USDC, deposits it and saves a default policy (your wallet will ask for each transaction). Click 2 swaps 100 mUSDC into WETH, the clean preset.
      </p>
      <div className="mt-[1rem] flex flex-wrap gap-[0.75rem]">
        <Button variant="primary" disabled={!ready || running} loading={running} onClick={() => void fund()}>
          1. Fund and set default policy
        </Button>
        <Button variant="pink" disabled={!address || running || presetBusy || !funded} onClick={onRunPresetA}>
          2. Run Preset A swap
        </Button>
      </div>
      {Object.keys(statuses).length > 0 ? (
        <ol className="mt-[1rem] space-y-[0.375rem] text-[0.8125rem]" aria-label="Quick-start progress">
          {(Object.keys(statuses) as QuickStepId[]).map((step) => {
            const status = statuses[step];
            return (
              <li key={step} className="flex items-center gap-[0.5rem]" data-step={step} data-status={status}>
                {status === "done" ? <ShieldCheck /> : status === "failed" ? <BlockBar /> : <RadarPulse />}
                {LABEL[step]}: {status}
              </li>
            );
          })}
        </ol>
      ) : null}
      {address && !ready ? <p role="status" className="mt-[0.75rem] text-[0.8125rem]">Reading your balances from Base Sepolia...</p> : null}
      {message ? <p role="status" className="mt-[0.75rem] text-[0.8125rem]">{message}</p> : null}
    </section>
  );
}
