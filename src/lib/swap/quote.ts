/** Output estimate for the mock router, which prices every swap at a fixed owner-set rate: out = in * numerator / denominator. */

export interface RouterRate {
  numerator: bigint;
  denominator: bigint;
}

export function expectedOut(amountIn: bigint, rate: RouterRate | undefined): bigint | undefined {
  if (!rate || rate.denominator === 0n || rate.numerator === 0n) return undefined;
  return (amountIn * rate.numerator) / rate.denominator;
}

export const SLIPPAGE_BPS = 100n; // 1%

/** The smallest output the user will accept. Rounds down, so the swap is never stricter than the quote. */
export function minOutFor(expected: bigint | undefined, slippageBps: bigint = SLIPPAGE_BPS): bigint {
  if (expected === undefined) return 0n;
  return (expected * (10_000n - slippageBps)) / 10_000n;
}
