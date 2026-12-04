import { getAddress, isAddress, type Address } from "viem";
import { z } from "zod";
import { baseSepoliaAddresses } from "@/lib/contracts/addresses";

/**
 * Canonical Base Mainnet <-> Base Sepolia token map (rules.md §3.3).
 *
 * CMC indexes Base MAINNET pools, while swaps execute against Base SEPOLIA test tokens. Every API response must
 * therefore carry `dataSourceChain` and `executionChain` so the Inspector stays transparent. This module is
 * client-safe (no secrets, no server-only imports).
 */
export const DATA_SOURCE_CHAIN = "base-mainnet" as const;
export const EXECUTION_CHAIN = "base-sepolia" as const;

export interface ChainLabels {
  dataSourceChain: typeof DATA_SOURCE_CHAIN;
  executionChain: typeof EXECUTION_CHAIN;
}

export const CHAIN_LABELS: ChainLabels = { dataSourceChain: DATA_SOURCE_CHAIN, executionChain: EXECUTION_CHAIN };

export type TokenRole = "input" | "target";
export type TokenPreset = "clean" | "risky";

const addressSchema = z
  .string()
  .refine((value) => isAddress(value, { strict: false }), "not a valid EVM address")
  .transform((value) => getAddress(value));

const tokenSchema = z.object({
  /** Symbol of the real Base Mainnet token CMC reports on. */
  symbol: z.string().min(1),
  name: z.string().min(1),
  mainnetAddress: addressSchema,
  /** Deployed mock token on Base Sepolia that stands in for it at execution time. */
  sepoliaAddress: addressSchema,
  /** Symbol of the Sepolia mock (may differ from `symbol` for stand-ins). */
  executionSymbol: z.string().min(1),
  /** Decimals of BOTH tokens; the Sepolia mock is deployed with the mainnet token's decimals. */
  decimals: z.number().int().min(0).max(36),
  role: z.enum(["input", "target"]),
  preset: z.enum(["clean", "risky"]).optional(),
  note: z.string().optional(),
});

export type RegistryToken = z.infer<typeof tokenSchema>;

function requireDeployed(name: "mUSDC" | "mWETH" | "mDEGEN"): Address {
  const address = baseSepoliaAddresses[name];
  if (!address) throw new Error(`Base Sepolia deployment for ${name} is missing from src/lib/contracts/addresses.ts`);
  return address;
}

/**
 * Audited entries. Preset A and B were chosen from live CMC data on 2026-11-28 (reasons in agents_files/memory.md).
 * RE-VERIFY BOTH ON 2026-12-08: "risky" and "clean" go stale.
 */
const RAW_TOKENS = [
  {
    symbol: "USDC",
    name: "USD Coin",
    mainnetAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    sepoliaAddress: requireDeployed("mUSDC"),
    executionSymbol: "mUSDC",
    decimals: 6,
    role: "input",
    note: "Swap input token (Locked Decision D2): USDC, 6 decimals, treated as $1 notional.",
  },
  {
    symbol: "WETH",
    name: "Wrapped Ether",
    mainnetAddress: "0x4200000000000000000000000000000000000006",
    sepoliaAddress: requireDeployed("mWETH"),
    executionSymbol: "mWETH",
    decimals: 18,
    role: "target",
    preset: "clean",
    note: "Preset A: deepest-liquidity Base pair with a full CMC security scan (27 checks, none hit).",
  },
  {
    symbol: "KOODOG",
    name: "KOODOG",
    mainnetAddress: "0x959cab61a105607a344af2ae1f5621b8bd9b2e30",
    sepoliaAddress: requireDeployed("mDEGEN"),
    executionSymbol: "mDEGEN",
    decimals: 18,
    role: "target",
    preset: "risky",
    note: "Preset B: real low-liquidity Base token with an upgradeable-contract flag and ~93% top-10 concentration. Executes against the mDEGEN mock.",
  },
] as const satisfies readonly z.input<typeof tokenSchema>[];

/** Validates, checksums and de-duplicates raw entries. Exported for tests. */
export function buildRegistry(raw: readonly z.input<typeof tokenSchema>[]): readonly RegistryToken[] {
  const tokens = z.array(tokenSchema).parse(raw);
  const seen = new Set<string>();
  for (const token of tokens) {
    for (const address of [token.mainnetAddress, token.sepoliaAddress]) {
      if (seen.has(address)) throw new Error(`Duplicate address in token registry: ${address}`);
      seen.add(address);
    }
  }
  return tokens;
}

export const TOKEN_REGISTRY: readonly RegistryToken[] = buildRegistry(RAW_TOKENS);

export class UnknownTokenError extends Error {
  constructor(address: string, direction: "mainnet" | "sepolia") {
    super(`No ${direction} token with address ${address} in the canonical registry`);
    this.name = "UnknownTokenError";
  }
}

function normalize(address: string, direction: "mainnet" | "sepolia"): Address {
  if (!isAddress(address, { strict: false })) throw new UnknownTokenError(address, direction);
  return getAddress(address);
}

/** Maps a Base Mainnet address (what CMC indexes) to the Sepolia token the vault executes against. */
export function resolveForExecution(mainnetAddress: string, registry: readonly RegistryToken[] = TOKEN_REGISTRY): RegistryToken {
  const target = normalize(mainnetAddress, "mainnet");
  const token = registry.find((t) => t.mainnetAddress === target);
  if (!token) throw new UnknownTokenError(mainnetAddress, "mainnet");
  return token;
}

/** Maps a Base Sepolia execution address back to the mainnet token whose live data should be fetched. */
export function resolveForData(sepoliaAddress: string, registry: readonly RegistryToken[] = TOKEN_REGISTRY): RegistryToken {
  const target = normalize(sepoliaAddress, "sepolia");
  const token = registry.find((t) => t.sepoliaAddress === target);
  if (!token) throw new UnknownTokenError(sepoliaAddress, "sepolia");
  return token;
}

/** Resolves a user-supplied symbol (case-insensitive) or mainnet address. Throws for anything unregistered. */
export function resolveToken(query: string, registry: readonly RegistryToken[] = TOKEN_REGISTRY): RegistryToken {
  const trimmed = query.trim();
  const bySymbol = registry.find((t) => t.symbol.toLowerCase() === trimmed.toLowerCase());
  return bySymbol ?? resolveForExecution(trimmed, registry);
}

export function getPreset(preset: TokenPreset, registry: readonly RegistryToken[] = TOKEN_REGISTRY): RegistryToken {
  const token = registry.find((t) => t.preset === preset);
  if (!token) throw new Error(`No registry token is marked as the ${preset} preset`);
  return token;
}

export function listTargets(registry: readonly RegistryToken[] = TOKEN_REGISTRY): readonly RegistryToken[] {
  return registry.filter((t) => t.role === "target");
}
