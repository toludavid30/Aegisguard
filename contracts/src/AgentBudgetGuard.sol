// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AegisGuardVault} from "./AegisGuardVault.sol";
import {RiskTypes} from "./libraries/RiskTypes.sol";

/// @title AgentBudgetGuard
/// @notice Lets a fund owner delegate bounded, expiring, revocable swap authority to an agent (for example an AI
///         agent). Every agent swap runs through `AegisGuardVault.executeProtectedSwapFor`, so agents obey the exact
///         same CMC risk policy as humans, and additionally cannot exceed the owner's budget.
/// @dev Grants are keyed by (owner, agent) so one agent can serve many owners without collision. The guard never
///      holds funds. It must be set as the vault's `trustedAgentGuard` (Locked Decision D3). Spent budget is
///      booked before the vault call (checks-effects-interactions); if the vault reverts, the whole transaction
///      reverts and `spentAmount` is unchanged.
contract AgentBudgetGuard is ReentrancyGuard {
    /// @notice Longest allowed grant duration.
    uint64 public constant MAX_GRANT_DURATION = 30 days;

    /// @notice Delegated authority of one agent over one owner's vault funds.
    struct AgentGrant {
        address owner;
        address token; // Input token the agent may spend (must be a vault-allowlisted stablecoin)
        uint256 totalBudget; // Total spend cap across the session
        uint256 spentAmount; // Cumulative spent
        uint256 maxPerTxAmount; // Single-action ceiling
        uint64 expiresAt; // Session expiration timestamp
        bool active;
    }

    /// @notice The vault agent swaps are routed through.
    AegisGuardVault public immutable VAULT;

    mapping(address owner => mapping(address agent => AgentGrant grant)) private _grants;

    /// @notice An owner created or replaced a grant (spent amount reset to zero).
    event AgentBudgetGranted(
        address indexed owner,
        address indexed agent,
        address indexed token,
        uint256 totalBudget,
        uint256 maxPerTxAmount,
        uint64 expiresAt
    );
    /// @notice An owner revoked a grant.
    event AgentBudgetRevoked(address indexed owner, address indexed agent);
    /// @notice An agent executed a swap against an owner's grant.
    event AgentSwapExecuted(
        address indexed owner,
        address indexed agent,
        address indexed token,
        uint256 amountIn,
        uint256 spentAmount,
        uint256 amountOut
    );

    error NoActiveGrant();
    error GrantExpired(uint64 expiresAt, uint256 currentTimestamp);
    error PerTxCapExceeded(uint256 requested, uint256 maxPerTx);
    error BudgetExceeded(uint256 requested, uint256 remaining);
    error TokenMismatch(address expected, address got);
    error InvalidGrantParams();
    error ZeroAddress();

    /// @param vault_ The `AegisGuardVault` that executes agent swaps.
    constructor(AegisGuardVault vault_) {
        if (address(vault_) == address(0)) revert ZeroAddress();
        VAULT = vault_;
    }

    /// @notice Grants (or replaces) the caller's budget for `agent`. Replacing resets `spentAmount` to zero.
    /// @param agent Address allowed to spend (non-zero).
    /// @param token Input token the agent may spend (non-zero).
    /// @param totalBudget Total spend cap, in `token` base units (non-zero).
    /// @param maxPerTxAmount Per-swap ceiling (non-zero, at most `totalBudget`).
    /// @param durationSec Grant lifetime in seconds (non-zero, at most 30 days).
    function grantAgentBudget(
        address agent,
        address token,
        uint256 totalBudget,
        uint256 maxPerTxAmount,
        uint64 durationSec
    ) external {
        if (
            agent == address(0) || token == address(0) || totalBudget == 0 || maxPerTxAmount == 0
                || maxPerTxAmount > totalBudget || durationSec == 0 || durationSec > MAX_GRANT_DURATION
        ) revert InvalidGrantParams();

        uint64 expiresAt = uint64(block.timestamp) + durationSec;
        _grants[msg.sender][agent] = AgentGrant({
            owner: msg.sender,
            token: token,
            totalBudget: totalBudget,
            spentAmount: 0,
            maxPerTxAmount: maxPerTxAmount,
            expiresAt: expiresAt,
            active: true
        });
        emit AgentBudgetGranted(msg.sender, agent, token, totalBudget, maxPerTxAmount, expiresAt);
    }

    /// @notice Immediately revokes the caller's grant for `agent` (owner kill switch).
    /// @param agent The agent whose grant is revoked.
    function revokeAgentBudget(address agent) external {
        AgentGrant storage grant = _grants[msg.sender][agent];
        if (!grant.active) revert NoActiveGrant();
        grant.active = false;
        emit AgentBudgetRevoked(msg.sender, agent);
    }

    /// @notice Executes a risk-gated swap on `owner`'s funds. `msg.sender` must be the granted agent.
    /// @param owner The fund owner whose grant, vault balance and policy apply.
    /// @param params Swap request; `tokenIn` must equal the grant token.
    /// @param att Relayer attestation for `owner` and `params.tokenOut`.
    /// @param sig Relayer signature over `att`.
    /// @return amountOut Amount of `tokenOut` credited to `owner`'s vault balance.
    function executeAgentSwap(
        address owner,
        RiskTypes.SwapParams calldata params,
        RiskTypes.RiskAttestation calldata att,
        bytes calldata sig
    ) external nonReentrant returns (uint256 amountOut) {
        AgentGrant storage grant = _grants[owner][msg.sender];
        if (!grant.active) revert NoActiveGrant();
        if (block.timestamp > grant.expiresAt) revert GrantExpired(grant.expiresAt, block.timestamp);
        if (params.tokenIn != grant.token) revert TokenMismatch(grant.token, params.tokenIn);
        if (params.amountIn > grant.maxPerTxAmount) revert PerTxCapExceeded(params.amountIn, grant.maxPerTxAmount);
        uint256 remaining = grant.totalBudget - grant.spentAmount;
        if (params.amountIn > remaining) revert BudgetExceeded(params.amountIn, remaining);

        // Effects before interactions: book the spend, then call the vault.
        uint256 spent = grant.spentAmount + params.amountIn;
        grant.spentAmount = spent;

        amountOut = VAULT.executeProtectedSwapFor(owner, params, att, sig);
        emit AgentSwapExecuted(owner, msg.sender, params.tokenIn, params.amountIn, spent, amountOut);
    }

    /// @notice Returns the grant of `agent` over `owner`'s funds (zeroed if none was ever created).
    /// @param owner The fund owner.
    /// @param agent The agent.
    /// @return The stored `AgentGrant`.
    function getGrant(address owner, address agent) external view returns (AgentGrant memory) {
        return _grants[owner][agent];
    }
}
