// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title RiskTypes
/// @notice Shared structs and flag constants for the AegisGuard contracts.
/// @dev `RiskAttestation` MUST stay field-for-field, type-for-type and in order identical to
///      `src/lib/risk/eip712.ts` and the typehash in `CMCRiskVerifier` (rules.md §4.2).
library RiskTypes {
    /// @notice Short-lived risk proof signed by the trusted relayer from live CoinMarketCap data.
    struct RiskAttestation {
        address user; // Vault owner or delegated agent beneficiary
        address tokenOut; // Target ERC-20 being evaluated
        uint16 devSniperBps; // Combined Dev + Sniper holding share (0..10000)
        uint16 top10Bps; // Top-10 holder concentration (0..10000)
        uint8 criticalRiskFlags; // Bitmask of critical Go+ flags (0 = clean), see FLAG_* below
        uint8 safetyScore; // Composite score (0..100)
        uint64 macroLiq1hUsd; // Global 1h CEX liquidations in whole USD
        uint64 poolLiquidityUsd; // Target DEX pool depth in whole USD
        uint64 issuedAt; // Unix timestamp when CMC data was signed
        uint256 nonce; // Strictly sequential per-user replay nonce
    }

    /// @notice A user's on-chain circuit breakers (prd.md §8.2, Locked Decision D7).
    struct RiskPolicy {
        uint16 maxDevSniperBps; // e.g. 1500 (15.00%)
        uint16 maxTop10Bps; // e.g. 4500 (45.00%)
        bool blockCriticalGoPlus; // true = revert if criticalRiskFlags > 0
        uint8 minSafetyScore; // e.g. 60
        uint64 maxMacroLiq1hUsd; // e.g. 150_000_000 ($150M)
        uint64 minPoolLiquidityUsd; // e.g. 50_000 ($50k)
        uint256 maxSingleSwapUsd; // Per-trade cap in USDC 6-decimal units (Locked Decision D2)
    }

    /// @notice Swap request routed through the vault.
    /// @dev prd.md §8 references `SwapParams` without defining it. Fields are inferred from the vault and
    ///      router usage in tasks.md 1.3 (tokenIn/tokenOut/amountIn, slippage floor, deadline). See memory.md.
    struct SwapParams {
        address tokenIn; // Allowlisted stablecoin sold (USDC, 6 decimals, treated as $1 notional per D2)
        address tokenOut; // Token bought; must equal the attestation's `tokenOut`
        uint256 amountIn; // Exact amount of `tokenIn` in base units
        uint256 minAmountOut; // Slippage floor forwarded to the router
        uint256 deadline; // Unix timestamp after which the swap must revert
    }

    // ---- criticalRiskFlags bit layout (Locked Decision D6) ----
    uint8 internal constant FLAG_HONEYPOT = 0x01;
    uint8 internal constant FLAG_MINTABLE_EXPLOIT = 0x02;
    uint8 internal constant FLAG_SELL_TAX_OVER_10 = 0x04;
    uint8 internal constant FLAG_HIDDEN_OWNER = 0x08;
    uint8 internal constant FLAG_PROXY_UPGRADEABLE = 0x10;
    uint8 internal constant FLAG_HIGH_BUY_TAX = 0x20;
    uint8 internal constant FLAG_RESERVED = 0x40;
    /// @dev Fail-closed marker: required CMC data was unavailable. Always blocking (rules.md §2.3).
    uint8 internal constant FLAG_DATA_UNAVAILABLE = 0x80;
}
