import { z } from "zod";

/** Browser-side validation of `/api/radar` and `/api/regime`. A response that does not match is shown as an error, never guessed at. */

const regimeSchema = z.enum(["NORMAL", "ELEVATED", "CASCADE_HALT"]);
export type RegimeName = z.infer<typeof regimeSchema>;

const macroSchema = z.object({
  regime: regimeSchema,
  total1hUsd: z.number(),
  long1hUsd: z.number().optional(),
  short1hUsd: z.number().optional(),
  total4hUsd: z.number(),
  total24hUsd: z.number(),
  lastUpdated: z.string().nullable().optional(),
  thresholds: z.object({ elevatedUsd: z.number(), cascadeHaltUsd: z.number() }),
});
export type MacroView = z.infer<typeof macroSchema>;

const cohortsSchema = z.object({
  smartMoney: z.number(),
  whales: z.number(),
  contracts: z.number(),
  snipers: z.number(),
  dev: z.number(),
  retail: z.number(),
  implausible: z.boolean(),
});
export type CohortView = z.infer<typeof cohortsSchema>;

const concentrationSchema = z.object({
  rawTop10Pct: z.number(),
  nonContractTop10Pct: z.number(),
  excludedContractPct: z.number(),
  excludedContractCount: z.number(),
  holdersConsidered: z.number(),
  implausible: z.boolean(),
});

const tokenSchema = z.object({
  symbol: z.string(),
  name: z.string(),
  mainnetAddress: z.string(),
  sepoliaAddress: z.string(),
  executionSymbol: z.string(),
  decimals: z.number(),
  preset: z.string().nullable(),
});
export type TokenInfo = z.infer<typeof tokenSchema>;

const traceSchema = z.array(z.unknown());

export const radarResponseSchema = z.object({
  token: tokenSchema,
  dataSourceChain: z.string(),
  executionChain: z.string(),
  xray: z.object({
    holders: z.array(
      z.object({
        address: z.string(),
        percent: z.number(),
        tags: z.array(z.string()),
        isTaggedContract: z.boolean(),
        label: z.string().optional(),
      }),
    ),
    concentration: concentrationSchema.nullable(),
    devSniperPct: z.number().nullable(),
    cohortCounts: z.unknown().nullable(),
    cohorts: cohortsSchema,
  }),
  security: z.object({
    securityLevel: z.string(),
    hasCoverage: z.boolean(),
    itemsChecked: z.number(),
    hits: z.array(z.object({ code: z.string(), riskCode: z.string().nullable(), riskyLevel: z.string().nullable() })),
  }),
  liquidity: z.object({
    deepestPoolAddress: z.string().nullable(),
    pools: z.array(
      z.object({ address: z.string(), exchange: z.string().nullable(), liquidityUsd: z.number(), volume24hUsd: z.number().nullable() }),
    ),
  }),
  macro: macroSchema,
  risk: z.object({
    safetyScore: z.number(),
    failClosed: z.boolean(),
    reasons: z.array(z.string()),
    breakdown: z.object({ cohort: z.number(), security: z.number(), liquidity: z.number(), macro: z.number(), score: z.number() }).nullable(),
    regime: regimeSchema,
    flags: z.object({ bitmask: z.number(), names: z.array(z.string()) }),
    unmappedSecurityHits: z.array(z.string()),
    attested: z.object({
      devSniperBps: z.number(),
      top10Bps: z.number(),
      criticalRiskFlags: z.number(),
      safetyScore: z.number(),
      macroLiq1hUsd: z.string(),
      poolLiquidityUsd: z.string(),
    }),
    devSniperPct: z.number().nullable(),
  }),
  inspectorTrace: traceSchema,
  generatedAt: z.string(),
});
export type RadarResponse = z.infer<typeof radarResponseSchema>;

export const regimeResponseSchema = z.object({
  macro: macroSchema,
  topAssets: z
    .array(z.object({ symbol: z.string(), name: z.string(), rank: z.number().optional(), total1hUsd: z.number(), total4hUsd: z.number(), total24hUsd: z.number() }))
    .nullable(),
  inspectorTrace: traceSchema,
  generatedAt: z.string(),
});
export type RegimeResponse = z.infer<typeof regimeResponseSchema>;

/** The fail-closed error envelope every route returns (rules.md §2.3). */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    failClosed: z.boolean().optional(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>["error"];
