import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { BudgetClass } from "./budget";

const storage = new AsyncLocalStorage<BudgetClass>();

/** Runs `fn` so every CoinMarketCap call made inside it is charged to `cls`. Calls outside any scope are `critical`. */
export function runWithBudgetClass<T>(cls: BudgetClass, fn: () => Promise<T>): Promise<T> {
  return storage.run(cls, fn);
}

export function currentBudgetClass(): BudgetClass {
  return storage.getStore() ?? "critical";
}
