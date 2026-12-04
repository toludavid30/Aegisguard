// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ICMCRiskVerifier} from "./interfaces/ICMCRiskVerifier.sol";
import {ISwapRouter} from "./interfaces/ISwapRouter.sol";
import {RiskTypes} from "./libraries/RiskTypes.sol";

/// @title AegisGuardVault
/// @notice Non-custodial vault that only swaps when a fresh relayer-signed risk attestation satisfies the
///         owner's on-chain policy. Unsafe swaps revert with typed custom errors before funds leave the vault.
/// @dev Trust assumptions (owner-set): one allowlisted swap router, an allowlist of 6-decimal stablecoin input
///      tokens (Locked Decision D2: `amountIn` is treated as $1-notional USD units), and one trusted agent
///      guard (D3). An unset policy is all zeros and therefore blocks every swap (fail closed).
///      Macro halt semantics: a swap reverts when attested 1h liquidations are `>=` the policy threshold,
///      so a threshold of $150M matches the CASCADE_HALT regime (`>= $150M`) exactly.
contract AegisGuardVault is ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;

    uint16 private constant MAX_BPS = 10_000;
    uint8 private constant MAX_SCORE = 100;
    uint8 private constant REQUIRED_INPUT_DECIMALS = 6;

    /// @notice Verifier that validates and consumes attestations.
    ICMCRiskVerifier public immutable VERIFIER;

    /// @notice The single allowlisted swap router.
    address public swapRouter;

    /// @notice The only contract allowed to call `executeProtectedSwapFor` (the agent budget guard).
    address public trustedAgentGuard;

    /// @notice Stablecoins accepted as `tokenIn`.
    mapping(address token => bool allowed) public allowedInputTokens;

    /// @notice Vault balance per user and token, in token base units.
    mapping(address user => mapping(address token => uint256 amount)) public balances;

    mapping(address user => RiskTypes.RiskPolicy policy) private _policies;

    // ---------------------------------------------------------------- events

    /// @notice A user deposited `amount` (measured) of `token`.
    event Deposited(address indexed user, address indexed token, uint256 amount);
    /// @notice A user withdrew `amount` of `token`.
    event Withdrawn(address indexed user, address indexed token, uint256 amount);
    /// @notice A user replaced their risk policy.
    event PolicyUpdated(address indexed user, RiskTypes.RiskPolicy policy);
    /// @notice A risk-gated swap executed.
    event ProtectedSwapExecuted(
        address indexed user,
        address indexed tokenIn,
        address indexed tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint256 nonce
    );
    /// @notice The owner changed the swap router.
    event SwapRouterUpdated(address indexed previousRouter, address indexed newRouter);
    /// @notice The owner allowed or disallowed an input token.
    event InputTokenUpdated(address indexed token, bool allowed);
    /// @notice The owner changed the trusted agent guard.
    event TrustedAgentGuardUpdated(address indexed previousGuard, address indexed newGuard);

    // ---------------------------------------------------------------- errors

    error DevSniperThresholdBreached(uint16 actual, uint16 maxAllowed);
    error Top10ConcentrationExceeded(uint16 actual, uint16 maxAllowed);
    error GoPlusRiskBlocked(uint8 flags);
    error SafetyScoreTooLow(uint8 actual, uint8 minRequired);
    error MacroCascadeHaltActive(uint64 actualLiq1h, uint64 maxAllowed);
    error PoolLiquidityTooThin(uint64 actualPoolUsd, uint64 minRequired);
    error SwapAmountExceedsCap(uint256 amountIn, uint256 maxAllowed);
    error InputTokenNotAllowed(address token);
    error AttestationBindingMismatch();
    error SlippageTooHigh(uint256 amountOut, uint256 minAmountOut);
    error DeadlineExpired(uint256 deadline, uint256 currentTimestamp);
    error InvalidSwapPair();
    error RouterNotSet();
    error NotTrustedAgentGuard();
    error InvalidPolicy();
    error InvalidInputTokenDecimals(uint8 decimals);
    error InsufficientBalance(uint256 available, uint256 requested);
    error ZeroAmount();
    error ZeroAddress();

    /// @param initialOwner Account that administers the router, input-token allowlist and agent guard.
    /// @param verifier_ The `CMCRiskVerifier` this vault consumes attestations from.
    constructor(address initialOwner, ICMCRiskVerifier verifier_) Ownable(initialOwner) {
        if (address(verifier_) == address(0)) revert ZeroAddress();
        VERIFIER = verifier_;
    }

    // ----------------------------------------------------------------- admin

    /// @notice Sets the single allowlisted swap router.
    /// @param router New router (non-zero).
    function setSwapRouter(address router) external onlyOwner {
        if (router == address(0)) revert ZeroAddress();
        emit SwapRouterUpdated(swapRouter, router);
        swapRouter = router;
    }

    /// @notice Allows or disallows a stablecoin as swap input. Allowed tokens must have 6 decimals (D2).
    /// @param token The ERC-20 token.
    /// @param allowed Whether it is accepted as `tokenIn`.
    function setAllowedInputToken(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        if (allowed) {
            uint8 decimals = IERC20Metadata(token).decimals();
            if (decimals != REQUIRED_INPUT_DECIMALS) revert InvalidInputTokenDecimals(decimals);
        }
        allowedInputTokens[token] = allowed;
        emit InputTokenUpdated(token, allowed);
    }

    /// @notice Sets the only contract allowed to call `executeProtectedSwapFor`. Zero disables the agent path.
    /// @param guard The agent budget guard address, or zero to disable.
    function setTrustedAgentGuard(address guard) external onlyOwner {
        emit TrustedAgentGuardUpdated(trustedAgentGuard, guard);
        // slither-disable-next-line missing-zero-check
        trustedAgentGuard = guard; // zero intentionally disables the agent path
    }

    // ------------------------------------------------------------- user funds

    /// @notice Deposits `amount` of `token` into the caller's vault balance.
    /// @dev Credits the measured balance change, so fee-on-transfer tokens cannot over-credit.
    /// @param token ERC-20 to deposit.
    /// @param amount Amount to pull from the caller, in base units.
    function deposit(address token, uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 before = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = IERC20(token).balanceOf(address(this)) - before;
        balances[msg.sender][token] += received;
        emit Deposited(msg.sender, token, received);
    }

    /// @notice Withdraws `amount` of `token` from the caller's vault balance.
    /// @param token ERC-20 to withdraw.
    /// @param amount Amount to send to the caller, in base units.
    function withdraw(address token, uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 available = balances[msg.sender][token];
        if (available < amount) revert InsufficientBalance(available, amount);
        balances[msg.sender][token] = available - amount;
        emit Withdrawn(msg.sender, token, amount);
        IERC20(token).safeTransfer(msg.sender, amount);
    }

    // ----------------------------------------------------------------- policy

    /// @notice Replaces the caller's risk policy.
    /// @param policy New thresholds. Basis-point fields must be <= 10_000 and `minSafetyScore` <= 100.
    function setPolicy(RiskTypes.RiskPolicy calldata policy) external {
        if (policy.maxDevSniperBps > MAX_BPS || policy.maxTop10Bps > MAX_BPS || policy.minSafetyScore > MAX_SCORE) {
            revert InvalidPolicy();
        }
        _policies[msg.sender] = policy;
        emit PolicyUpdated(msg.sender, policy);
    }

    /// @notice Returns a user's current policy (all zeros if never set).
    /// @param user The policy owner.
    /// @return The user's `RiskPolicy`.
    function getPolicy(address user) external view returns (RiskTypes.RiskPolicy memory) {
        return _policies[user];
    }

    // ------------------------------------------------------------------ swaps

    /// @notice Swaps the caller's vault funds if the attestation satisfies the caller's policy.
    /// @param params Swap request (`tokenIn` must be an allowlisted stablecoin).
    /// @param att Relayer attestation; `att.user` must be the caller and `att.tokenOut` must equal `params.tokenOut`.
    /// @param sig Relayer signature over `att`.
    /// @return amountOut Measured amount of `tokenOut` credited to the caller's vault balance.
    function executeProtectedSwap(
        RiskTypes.SwapParams calldata params,
        RiskTypes.RiskAttestation calldata att,
        bytes calldata sig
    ) external nonReentrant returns (uint256 amountOut) {
        return _execute(msg.sender, params, att, sig);
    }

    /// @notice Swaps `user`'s vault funds under `user`'s policy. Callable only by the trusted agent guard (D3).
    /// @param user The fund owner whose balance and policy apply.
    /// @param params Swap request.
    /// @param att Relayer attestation; `att.user` must equal `user`.
    /// @param sig Relayer signature over `att`.
    /// @return amountOut Measured amount of `tokenOut` credited to `user`'s vault balance.
    function executeProtectedSwapFor(
        address user,
        RiskTypes.SwapParams calldata params,
        RiskTypes.RiskAttestation calldata att,
        bytes calldata sig
    ) external nonReentrant returns (uint256 amountOut) {
        if (msg.sender != trustedAgentGuard) revert NotTrustedAgentGuard();
        return _execute(user, params, att, sig);
    }

    // --------------------------------------------------------------- internals

    function _execute(
        address user,
        RiskTypes.SwapParams calldata params,
        RiskTypes.RiskAttestation calldata att,
        bytes calldata sig
    ) private returns (uint256 amountOut) {
        // 1. Request checks.
        _validateRequest(user, params, att);
        // 2. Verify the relayer signature and consume the nonce.
        VERIFIER.verifyAndConsume(att, sig);
        // 3. Policy checks against the attested telemetry.
        _enforcePolicy(_policies[user], att);
        // 4-5. Debit, swap through the allowlisted router, credit the measured output.
        amountOut = _swap(user, params);
        emit ProtectedSwapExecuted(user, params.tokenIn, params.tokenOut, params.amountIn, amountOut, att.nonce);
    }

    function _validateRequest(
        address user,
        RiskTypes.SwapParams calldata params,
        RiskTypes.RiskAttestation calldata att
    ) private view {
        if (swapRouter == address(0)) revert RouterNotSet();
        if (!allowedInputTokens[params.tokenIn]) revert InputTokenNotAllowed(params.tokenIn);
        if (params.tokenOut == params.tokenIn || params.tokenOut == address(0)) revert InvalidSwapPair();
        if (params.tokenOut != att.tokenOut || att.user != user) revert AttestationBindingMismatch();
        if (params.amountIn == 0) revert ZeroAmount();
        uint256 cap = _policies[user].maxSingleSwapUsd;
        if (params.amountIn > cap) revert SwapAmountExceedsCap(params.amountIn, cap);
        if (block.timestamp > params.deadline) revert DeadlineExpired(params.deadline, block.timestamp);
    }

    function _enforcePolicy(RiskTypes.RiskPolicy storage policy, RiskTypes.RiskAttestation calldata att) private view {
        uint8 flags = att.criticalRiskFlags;
        // DATA_UNAVAILABLE is a fail-closed marker and blocks regardless of the user's Go+ toggle.
        if ((flags & RiskTypes.FLAG_DATA_UNAVAILABLE) != 0 || (policy.blockCriticalGoPlus && flags != 0)) {
            revert GoPlusRiskBlocked(flags);
        }
        if (att.devSniperBps > policy.maxDevSniperBps) {
            revert DevSniperThresholdBreached(att.devSniperBps, policy.maxDevSniperBps);
        }
        if (att.top10Bps > policy.maxTop10Bps) revert Top10ConcentrationExceeded(att.top10Bps, policy.maxTop10Bps);
        if (att.safetyScore < policy.minSafetyScore) revert SafetyScoreTooLow(att.safetyScore, policy.minSafetyScore);
        if (att.macroLiq1hUsd >= policy.maxMacroLiq1hUsd) {
            revert MacroCascadeHaltActive(att.macroLiq1hUsd, policy.maxMacroLiq1hUsd);
        }
        if (att.poolLiquidityUsd < policy.minPoolLiquidityUsd) {
            revert PoolLiquidityTooThin(att.poolLiquidityUsd, policy.minPoolLiquidityUsd);
        }
    }

    function _swap(address user, RiskTypes.SwapParams calldata params) private returns (uint256 amountOut) {
        uint256 available = balances[user][params.tokenIn];
        if (available < params.amountIn) revert InsufficientBalance(available, params.amountIn);
        balances[user][params.tokenIn] = available - params.amountIn;

        IERC20 tokenIn = IERC20(params.tokenIn);
        IERC20 tokenOut = IERC20(params.tokenOut);
        address router = swapRouter;
        uint256 inBefore = tokenIn.balanceOf(address(this));
        uint256 outBefore = tokenOut.balanceOf(address(this));

        // slither-disable-start reentrancy-balance,reentrancy-no-eth,unused-return
        // Safe: every user-facing state-changing entry point is `nonReentrant`, and the router return value
        // is intentionally ignored in favour of measured balance deltas.
        tokenIn.forceApprove(router, params.amountIn);
        ISwapRouter(router)
            .swapExactTokensForTokens(
                params.tokenIn, params.tokenOut, params.amountIn, params.minAmountOut, address(this), params.deadline
            );
        tokenIn.forceApprove(router, 0);
        // slither-disable-end reentrancy-balance,reentrancy-no-eth,unused-return

        // Trust measured balance deltas, never the router's return value.
        uint256 outAfter = tokenOut.balanceOf(address(this));
        amountOut = outAfter > outBefore ? outAfter - outBefore : 0;
        // slither-disable-next-line incorrect-equality
        if (amountOut == 0 || amountOut < params.minAmountOut) revert SlippageTooHigh(amountOut, params.minAmountOut);
        balances[user][params.tokenOut] += amountOut;

        // If the router pulled less than approved, return the unspent input to the user.
        uint256 inAfter = tokenIn.balanceOf(address(this));
        uint256 spent = inBefore > inAfter ? inBefore - inAfter : 0;
        if (spent < params.amountIn) balances[user][params.tokenIn] += params.amountIn - spent;
    }
}
