"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PresetPills } from "@/components/radar/TokenXRay";
import { FailClosedBanner } from "@/components/radar/FailClosedBanner";
import { LiveToasts } from "@/components/radar/LiveToasts";
import { StatusRibbon } from "@/components/shell/StatusRibbon";
import { WrongChainGuard } from "@/components/web3/WrongChainGuard";
import { useRadar } from "@/hooks/useRadar";
import { useProtectedSwap } from "@/hooks/useProtectedSwap";
import { useStream } from "@/hooks/useStream";
import { useSwapData } from "@/hooks/useSwapData";
import { deployed } from "@/lib/contracts/calls";
import { currentData } from "@/lib/radar/fetchState";
import { getPreset, resolveToken } from "@/lib/registry/tokens";
import { showToken, tryParseUsdc } from "@/lib/swap/amount";
import { evaluatePreflight, telemetryFrom } from "@/lib/swap/preflight";
import { minOutFor } from "@/lib/swap/quote";
import { QUICK_START_SWAP_USDC } from "@/lib/swap/quickStart";
import { useAccount } from "wagmi";
import { PreflightChecklist } from "./PreflightChecklist";
import { QuickStart } from "./QuickStart";
import { SwapCard } from "./SwapCard";
import { VaultPanel } from "./VaultPanel";

const DEADLINE_SEC = 300n;

export function SwapScreen() {
  const { isConnected } = useAccount();
  const radar = useRadar();
  const stream = useStream();
  const swap = useProtectedSwap();

  const [symbol, setSymbol] = useState<string>(() => getPreset("clean").symbol);
  const [amount, setAmount] = useState("100");
  const [bypass, setBypass] = useState(false);
  const [pendingPresetRun, setPendingPresetRun] = useState(false);

  const token = useMemo(() => resolveToken(symbol), [symbol]);
  const amountIn = tryParseUsdc(amount);
  const data = useSwapData(token.sepoliaAddress, amountIn ?? 0n);

  // Fresh risk data for whichever token is selected.
  useEffect(() => {
    void radar.load(symbol);
  }, [symbol, radar.load]); // eslint-disable-line react-hooks/exhaustive-deps

  const radarData = currentData(radar.state);
  const radarReady = radar.state.status === "ready" && radarData?.token.symbol === token.symbol;
  const preflight = useMemo(
    () => (radarReady && radarData && amountIn !== undefined ? evaluatePreflight(data.policy, telemetryFrom(radarData.risk.attested), amountIn) : undefined),
    [radarReady, radarData, data.policy, amountIn],
  );

  const minAmountOut = minOutFor(data.expectedOut);
  const insufficientVault = amountIn !== undefined && data.vaultBalance !== undefined && data.vaultBalance < amountIn;

  let blockedReason = "";
  if (!isConnected) blockedReason = "Connect a wallet to swap.";
  else if (amountIn === undefined) blockedReason = "Enter an amount.";
  else if (radar.state.status === "error") blockedReason = "Risk data is unavailable, so the swap is blocked (fail closed).";
  else if (!radarReady || !preflight) blockedReason = "Loading fresh risk data…";
  else if (data.expectedOut === undefined) blockedReason = "Loading the router quote…";
  else if (insufficientVault) blockedReason = "Your vault balance is too low. Deposit more first.";
  else if (preflight.breached && !bypass) blockedReason = `Blocked by your policy: ${preflight.firstBreach?.label} (${preflight.firstBreach?.vaultError}).`;

  const runSwap = () => {
    if (amountIn === undefined) return;
    void swap.swap({
      tokenIn: deployed("mUSDC"),
      tokenOut: token.sepoliaAddress,
      amountIn,
      minAmountOut,
      deadlineSec: DEADLINE_SEC,
      bypassPreCheck: bypass,
    });
  };

  // Quick-start click 2: select Preset A, then swap as soon as its data is ready.
  const runPresetA = () => {
    swap.reset();
    setSymbol(getPreset("clean").symbol);
    setAmount(String(QUICK_START_SWAP_USDC));
    setBypass(false);
    setPendingPresetRun(true);
  };
  const runSwapRef = useRef(runSwap);
  runSwapRef.current = runSwap;
  useEffect(() => {
    if (!pendingPresetRun || blockedReason !== "" || token.symbol !== getPreset("clean").symbol) return;
    setPendingPresetRun(false);
    runSwapRef.current();
  }, [pendingPresetRun, blockedReason, token.symbol]);

  const expectedText = data.expectedOut === undefined ? undefined : showToken(data.expectedOut, token.decimals);

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <StatusRibbon active="swap" />
      <main className="mx-auto max-w-shell space-y-[1.5rem] px-[1.25rem] py-[2rem]">
        <div>
          <h1 className="text-[2rem] font-medium tracking-tight text-balance md:text-[2.5rem]">Protected Swap</h1>
          <p className="mt-[0.375rem] max-w-[46rem] text-[1rem] text-ink-muted text-pretty">
            The vault checks a fresh, signed risk attestation before every swap and reverts onchain when your policy is breached. Try the clean preset, then the risky one with the firewall test switched on.
          </p>
        </div>

        <PresetPills active={symbol} onPick={(next) => { swap.reset(); setSymbol(next); setBypass(false); }} />
        <WrongChainGuard />

        <div className="grid gap-[1.5rem] lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-[1.5rem]">
            <SwapCard
              token={token}
              dataSourceChain={radarData?.dataSourceChain ?? "base-mainnet"}
              executionChain={radarData?.executionChain ?? "base-sepolia"}
              amount={amount}
              onAmount={setAmount}
              amountValid={amountIn !== undefined}
              expectedOut={expectedText}
              bypass={bypass}
              onBypass={setBypass}
              simulation={swap.simulation}
              blockedReason={blockedReason}
              breached={preflight?.breached ?? false}
              busy={swap.busy}
              state={swap.state}
              onSwap={runSwap}
              onReset={swap.reset}
            />
            {radar.state.status === "error" ? (
              <FailClosedBanner error={radar.state.error} httpStatus={radar.state.httpStatus} onRetry={() => void radar.load(symbol)} />
            ) : preflight ? (
              <PreflightChecklist result={preflight} token={token.symbol} />
            ) : (
              <div className="h-[16rem] animate-pulse rounded-card-sm bg-tint" aria-busy="true" aria-label="Loading pre-flight checklist" />
            )}
          </div>
          <div className="space-y-[1.5rem]">
            <QuickStart
              readState={() =>
                data.loaded && data.walletBalance !== undefined && data.vaultBalance !== undefined && data.allowance !== undefined
                  ? { walletBalance: data.walletBalance, vaultBalance: data.vaultBalance, allowance: data.allowance, policySet: data.policySet }
                  : undefined
              }
              onRunPresetA={runPresetA}
              presetBusy={swap.busy}
            />
            <VaultPanel walletBalance={data.walletBalance} vaultBalance={data.vaultBalance} />
          </div>
        </div>
      </main>
      <LiveToasts stream={stream} />
    </div>
  );
}
