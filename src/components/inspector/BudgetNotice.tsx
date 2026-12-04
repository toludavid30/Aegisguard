"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { WarnTriangle } from "@/components/icons";

const budgetSchema = z.object({ creditsLow: z.boolean(), creditsExhausted: z.boolean(), breakerOpenSec: z.number() });

/** Shows, in words, when the shared CoinMarketCap budget is running low or CoinMarketCap rate limited the app. */
export function BudgetNotice() {
  const [state, setState] = useState<z.infer<typeof budgetSchema> | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const response = await fetch("/api/budget", { cache: "no-store" });
        const parsed = budgetSchema.safeParse(await response.json());
        if (live && parsed.success) setState(parsed.data);
      } catch {
        /* the notice is optional: no answer means nothing to show */
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  if (!state || (!state.creditsLow && !state.creditsExhausted && state.breakerOpenSec <= 0)) return null;
  return (
    <div role="status" data-testid="budget-notice" className="mb-[0.75rem] space-y-[0.375rem]">
      {state.creditsExhausted ? (
        <p className="flex items-center gap-[0.5rem] rounded-control bg-pink px-[0.875rem] py-[0.5rem] text-[0.8125rem] font-medium text-abyss"><WarnTriangle aria-hidden="true" /> Credits exhausted: only cached CoinMarketCap data is served.</p>
      ) : state.creditsLow ? (
        <p className="flex items-center gap-[0.5rem] rounded-control bg-pink px-[0.875rem] py-[0.5rem] text-[0.8125rem] font-medium text-abyss"><WarnTriangle aria-hidden="true" /> Credits low: the agent and the live feed are paused to keep the core checks working.</p>
      ) : null}
      {state.breakerOpenSec > 0 ? (
        <p className="flex items-center gap-[0.5rem] rounded-control bg-pink px-[0.875rem] py-[0.5rem] text-[0.8125rem] font-medium text-abyss"><WarnTriangle aria-hidden="true" /> CMC rate limited, retry in {state.breakerOpenSec}s.</p>
      ) : null}
    </div>
  );
}
