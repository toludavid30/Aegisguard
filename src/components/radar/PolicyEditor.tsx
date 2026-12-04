"use client";

import { useEffect, useId, useState } from "react";
import { useAccount } from "wagmi";
import { TxLifecycleBar } from "@/components/tx/TxLifecycleBar";
import { Button } from "@/components/ui/Button";
import { WrongChainGuard } from "@/components/web3/WrongChainGuard";
import { usePolicy, useSetPolicy } from "@/hooks/usePolicy";
import { DEFAULT_FORM, POLICY_FIELDS, isDirty, toForm, toPolicyInput, type FieldSpec, type PolicyForm } from "@/lib/radar/policyForm";

function Slider({ spec, value, onChain, onChange }: { spec: FieldSpec; value: number; onChain: number | undefined; onChange: (value: number) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="flex flex-wrap items-baseline justify-between gap-[0.5rem] text-[0.875rem] font-medium text-ink">
        <span>{spec.label}</span>
        <span className="font-mono tabular" data-testid={`value-${spec.key}`}>
          {spec.format(value)}
        </span>
      </label>
      <input
        id={id}
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        aria-valuetext={spec.format(value)}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-[0.375rem] h-[2.75rem] w-full accent-[#171F44]"
      />
      <p id={`${id}-hint`} className="flex flex-wrap justify-between gap-x-[1rem] text-[0.75rem] text-ink-muted">
        <span>{spec.hint}</span>
        <span className="font-mono" data-testid={`onchain-${spec.key}`}>
          {onChain === undefined ? "Not saved yet" : `Onchain: ${spec.format(onChain)}`}
        </span>
      </p>
    </div>
  );
}

/**
 * Edits every `RiskPolicy` field and saves it with `AegisGuardVault.setPolicy`. The current onchain values load
 * first and sit beside each slider, so an unsaved edit is always visible as a difference.
 */
export function PolicyEditor() {
  const { address, isConnected } = useAccount();
  const { policy, isLoading, isSet } = usePolicy();
  const { setPolicy, state, reset, busy } = useSetPolicy();
  const [form, setForm] = useState<PolicyForm>(DEFAULT_FORM);
  const [seeded, setSeeded] = useState<string | null>(null);

  // Seed the sliders once per wallet from the onchain policy (or the demo defaults when none is saved).
  useEffect(() => {
    if (!address || isLoading || seeded === address) return;
    setForm(policy && isSet ? toForm(policy) : DEFAULT_FORM);
    setSeeded(address);
  }, [address, isLoading, policy, isSet, seeded]);

  const onchain = policy && isSet ? toForm(policy) : undefined;
  const dirty = isDirty(form, policy && isSet ? policy : undefined);
  const set = <K extends keyof PolicyForm>(key: K, value: PolicyForm[K]) => setForm((current) => ({ ...current, [key]: value }));

  return (
    <div className="space-y-[1.25rem]" data-testid="policy-editor">
      <WrongChainGuard />
      {isConnected && isLoading ? <div className="h-[2.75rem] animate-pulse rounded-control bg-tint" role="status" aria-busy="true" aria-label="Loading your onchain policy" /> : null}
      {isConnected && !isLoading && !isSet ? (
        <p className="rounded-control border border-dashed border-hairline p-[0.875rem] text-[0.8125rem] text-ink-muted" data-testid="no-policy">
          No policy saved onchain for this wallet yet. Until you save one, every swap is blocked (fail-closed). The sliders start from the demo defaults.
        </p>
      ) : null}
      <div className="grid gap-[1.25rem] md:grid-cols-2">
        {POLICY_FIELDS.map((spec) => (
          <Slider key={spec.key} spec={spec} value={form[spec.key]} onChain={onchain?.[spec.key]} onChange={(value) => set(spec.key, value)} />
        ))}
      </div>
      <label className="flex min-h-[2.75rem] cursor-pointer items-center justify-between gap-[1rem] rounded-control border border-hairline bg-pure px-[0.875rem]">
        <span>
          <span className="block text-[0.875rem] font-medium text-ink">Block critical Go+ flags</span>
          <span className="block text-[0.75rem] text-ink-muted">Any honeypot, mintable, tax, owner or upgradeable flag stops the swap.</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={form.blockCriticalGoPlus}
          onChange={(event) => set("blockCriticalGoPlus", event.target.checked)}
          className="h-[1.5rem] w-[1.5rem] accent-[#171F44]"
        />
        <span className="font-mono text-[0.75rem] text-ink-muted" aria-hidden="true">
          {form.blockCriticalGoPlus ? "ON" : "OFF"}
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-[0.75rem]">
        <Button
          variant="dark"
          size="lg"
          loading={busy}
          disabled={!isConnected || busy || !dirty}
          onClick={() => {
            reset();
            void setPolicy(toPolicyInput(form));
          }}
        >
          Save Policy On-Chain
        </Button>
        <span className="text-[0.8125rem] text-ink-muted" data-testid="policy-status">
          {!isConnected ? "Connect a wallet to save." : dirty ? "Unsaved changes." : "Matches your onchain policy."}
        </span>
      </div>
      {state.status !== "idle" || state.notice ? <TxLifecycleBar state={state} showAttesting={false} /> : null}
    </div>
  );
}
