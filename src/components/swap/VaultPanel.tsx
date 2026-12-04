"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { Button } from "@/components/ui/Button";
import { TxLifecycleBar } from "@/components/tx/TxLifecycleBar";
import { useDeposit, useWithdraw } from "@/hooks/useVault";
import { useWriteFlow } from "@/hooks/useWriteFlow";
import { deployed, mintRequest } from "@/lib/contracts/calls";
import { faucetStatus, formatCooldown, markFaucetUsed } from "@/lib/swap/faucet";
import { tryParseUsdc, showUsdc } from "@/lib/swap/amount";
import { FAUCET_AMOUNT } from "@/lib/swap/quickStart";

export interface VaultPanelProps {
  walletBalance: bigint | undefined;
  vaultBalance: bigint | undefined;
}

/** Mock-USDC faucet, deposit and withdraw. Amounts are typed as USDC and converted to 6-decimal base units. */
export function VaultPanel({ walletBalance, vaultBalance }: VaultPanelProps) {
  const { address } = useAccount();
  const usdc = deployed("mUSDC");
  const [amount, setAmount] = useState("100");
  const parsed = tryParseUsdc(amount);
  const deposit = useDeposit();
  const withdraw = useWithdraw();
  const faucet = useWriteFlow();

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const cooldown = address ? faucetStatus(window.localStorage, address, now) : { ready: true, retryInMs: 0 };

  const mint = async () => {
    if (!address || !cooldown.ready) return;
    const status = await faucet.run(mintRequest(usdc, address, FAUCET_AMOUNT));
    if (status === "confirmed") markFaucetUsed(window.localStorage, address, Date.now());
  };

  const active = deposit.state.status !== "idle" ? deposit : withdraw.state.status !== "idle" ? withdraw : null;
  const busy = deposit.busy || withdraw.busy || faucet.busy;

  return (
    <section aria-labelledby="vault-title" className="rounded-card bg-pure p-[1.5rem] shadow-sm">
      <h2 id="vault-title" className="text-[1.25rem] font-medium tracking-tight">
        Vault
      </h2>
      <p className="mb-[1rem] mt-[0.25rem] text-[0.8125rem] text-ink-muted text-pretty">
        Swaps spend from your vault balance, not your wallet. Mock USDC is free on Base Sepolia.
      </p>

      <dl className="grid grid-cols-2 gap-[0.75rem]">
        <div className="rounded-control bg-tint px-[0.9rem] py-[0.7rem]">
          <dt className="text-eyebrow uppercase text-ink-muted">Wallet mUSDC</dt>
          <dd className="font-mono text-[1.125rem] tabular" data-testid="wallet-balance">{showUsdc(walletBalance)}</dd>
        </div>
        <div className="rounded-control bg-tint px-[0.9rem] py-[0.7rem]">
          <dt className="text-eyebrow uppercase text-ink-muted">In the vault</dt>
          <dd className="font-mono text-[1.125rem] tabular" data-testid="vault-balance">{showUsdc(vaultBalance)}</dd>
        </div>
      </dl>

      <div className="mt-[1rem] flex flex-wrap items-end gap-[0.5rem]">
        <label className="flex-1 text-[0.8125rem] text-ink-muted">
          Amount (USDC)
          <input
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-invalid={parsed === undefined}
            className="mt-[0.25rem] block min-h-[2.75rem] w-full rounded-control border border-hairline bg-pure px-[0.75rem] font-mono text-[1rem] text-ink"
          />
        </label>
        <Button variant="dark" disabled={!address || parsed === undefined || busy} loading={deposit.busy} onClick={() => parsed && void deposit.deposit(usdc, parsed)}>
          Deposit
        </Button>
        <Button variant="outline" disabled={!address || parsed === undefined || busy} loading={withdraw.busy} onClick={() => parsed && void withdraw.withdraw(usdc, parsed)}>
          Withdraw
        </Button>
      </div>
      {parsed === undefined && amount.trim() !== "" ? <p role="alert" className="mt-[0.375rem] text-[0.75rem] text-ink">Enter an amount above 0 with at most 6 decimals.</p> : null}

      <div className="mt-[1rem] flex flex-wrap items-center gap-[0.75rem] border-t border-hairline pt-[1rem]">
        <Button variant="primary" disabled={!address || !cooldown.ready || busy} loading={faucet.busy} onClick={() => void mint()}>
          Mint 1,000 mock USDC
        </Button>
        <span className="text-[0.75rem] text-ink-muted" data-testid="faucet-note">
          {!address ? "Connect a wallet to use the faucet." : cooldown.ready ? "One mint every 5 minutes per wallet." : `Next mint in ${formatCooldown(cooldown.retryInMs)}.`}
        </span>
      </div>

      {[active ? { key: "vault", state: active.state, reset: active.reset } : null, faucet.state.status !== "idle" ? { key: "faucet", state: faucet.state, reset: faucet.reset } : null].map((item) =>
        item ? (
          <div key={item.key} className="mt-[1rem] space-y-[0.5rem]">
            <TxLifecycleBar state={item.state} showAttesting={false} />
            {item.state.status === "confirmed" || item.state.status === "reverted" ? (
              <Button variant="ghost" onClick={item.reset}>
                Dismiss
              </Button>
            ) : null}
          </div>
        ) : null,
      )}
    </section>
  );
}
