/**
 * "Judge Quick-Start" (FR-4.2). Two clicks: (1) fund the vault and save the default policy, (2) run Preset A.
 * Click 1 may need several wallet confirmations; this module decides which ones, in order, and nothing more.
 */

export const USDC_UNIT = 1_000_000n;
/** What click 1 makes sure the vault holds. Preset A swaps 100 mUSDC, so this covers several runs. */
export const QUICK_START_VAULT_TARGET = 500n * USDC_UNIT;
/** One faucet click mints this much mock USDC. */
export const FAUCET_AMOUNT = 1_000n * USDC_UNIT;
/** The amount the Preset A run swaps. */
export const QUICK_START_SWAP_USDC = 100n;

export type QuickStepId = "mint" | "approve" | "deposit" | "policy";

export interface QuickStartState {
  walletBalance: bigint;
  vaultBalance: bigint;
  allowance: bigint;
  policySet: boolean;
  /** False while the faucet cooldown is active. */
  faucetReady: boolean;
}

export interface QuickStartPlan {
  steps: QuickStepId[];
  /** Base units that must reach the vault; 0 when it already holds enough. */
  depositAmount: bigint;
  /** Set when the plan cannot proceed, with the plain reason. */
  blocked?: string;
}

export function planQuickStart(state: QuickStartState): QuickStartPlan {
  const steps: QuickStepId[] = [];
  const depositAmount = state.vaultBalance >= QUICK_START_VAULT_TARGET ? 0n : QUICK_START_VAULT_TARGET - state.vaultBalance;

  if (depositAmount > 0n) {
    if (state.walletBalance < depositAmount) {
      if (!state.faucetReady) {
        return { steps: [], depositAmount, blocked: "Your wallet has too little mock USDC and the faucet is cooling down. Wait a moment, then try again." };
      }
      steps.push("mint");
    }
    if (state.allowance < depositAmount) steps.push("approve");
    steps.push("deposit");
  }
  if (!state.policySet) steps.push("policy");
  return { steps, depositAmount };
}

export type QuickStepStatus = "pending" | "running" | "done" | "failed";

export interface QuickStartResult {
  completed: QuickStepId[];
  failedAt?: QuickStepId;
}

/**
 * Runs the steps one after another and stops at the first that does not confirm, so a rejected wallet prompt never
 * leaves the next step firing blind. `run` resolves to true only when the transaction confirmed.
 */
export async function executeQuickStart(
  steps: readonly QuickStepId[],
  run: (step: QuickStepId) => Promise<boolean>,
  onStatus?: (step: QuickStepId, status: QuickStepStatus) => void,
): Promise<QuickStartResult> {
  const completed: QuickStepId[] = [];
  for (const step of steps) {
    onStatus?.(step, "running");
    let ok = false;
    try {
      ok = await run(step);
    } catch {
      ok = false;
    }
    if (!ok) {
      onStatus?.(step, "failed");
      return { completed, failedAt: step };
    }
    completed.push(step);
    onStatus?.(step, "done");
  }
  return { completed };
}
