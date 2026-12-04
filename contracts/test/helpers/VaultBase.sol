// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CMCRiskVerifier} from "../../src/CMCRiskVerifier.sol";
import {AegisGuardVault} from "../../src/AegisGuardVault.sol";
import {ICMCRiskVerifier} from "../../src/interfaces/ICMCRiskVerifier.sol";
import {RiskTypes} from "../../src/libraries/RiskTypes.sol";
import {MockERC20} from "../../src/mocks/MockERC20.sol";
import {MockSwapRouter} from "../../src/mocks/MockSwapRouter.sol";

/// @dev Shared fixture: verifier + vault + mUSDC/mX/mY + router, a funded user and a default policy.
abstract contract VaultBase is Test {
    CMCRiskVerifier internal verifier;
    AegisGuardVault internal vault;
    MockERC20 internal usdc;
    MockERC20 internal tokenX;
    MockERC20 internal tokenY;
    MockSwapRouter internal router;

    uint256 internal relayerKey = 0xA11CE;
    address internal relayer;
    address internal owner = makeAddr("owner");
    address internal user = makeAddr("user");
    address internal other = makeAddr("other");
    address internal guard = makeAddr("agentGuard");
    address internal stranger = makeAddr("stranger");

    uint256 internal constant T0 = 1_700_000_000;
    uint256 internal constant USER_DEPOSIT = 50_000e6;

    bytes32 internal constant TYPEHASH = keccak256(
        "RiskAttestation(address user,address tokenOut,uint16 devSniperBps,uint16 top10Bps,uint8 criticalRiskFlags,uint8 safetyScore,uint64 macroLiq1hUsd,uint64 poolLiquidityUsd,uint64 issuedAt,uint256 nonce)"
    );

    function setUp() public virtual {
        vm.warp(T0);
        relayer = vm.addr(relayerKey);

        usdc = new MockERC20("Mock USDC", "mUSDC", 6);
        tokenX = new MockERC20("Mock X", "mX", 18);
        tokenY = new MockERC20("Mock Y", "mY", 18);
        verifier = new CMCRiskVerifier(owner, relayer);
        vault = new AegisGuardVault(owner, ICMCRiskVerifier(address(verifier)));
        router = new MockSwapRouter(owner);

        vm.startPrank(owner);
        verifier.setConsumer(address(vault), true);
        vault.setSwapRouter(address(router));
        vault.setAllowedInputToken(address(usdc), true);
        vault.setTrustedAgentGuard(guard);
        router.setRate(address(usdc), address(tokenX), 2e12, 1); // 1 USDC -> 2 X
        router.setRate(address(usdc), address(tokenY), 1e12, 1); // 1 USDC -> 1 Y
        vm.stopPrank();

        tokenX.mint(address(router), 1e30);
        tokenY.mint(address(router), 1e30);

        _fund(user);
        _fund(other);
        vm.prank(user);
        vault.setPolicy(_policy());
    }

    function _fund(address who) internal {
        usdc.mint(who, USER_DEPOSIT * 2);
        vm.startPrank(who);
        usdc.approve(address(vault), type(uint256).max);
        vault.deposit(address(usdc), USER_DEPOSIT);
        vm.stopPrank();
    }

    // ------------------------------------------------------------- builders

    function _policy() internal pure returns (RiskTypes.RiskPolicy memory) {
        return RiskTypes.RiskPolicy({
            maxDevSniperBps: 1500,
            maxTop10Bps: 4500,
            blockCriticalGoPlus: true,
            minSafetyScore: 60,
            maxMacroLiq1hUsd: 150_000_000,
            minPoolLiquidityUsd: 50_000,
            maxSingleSwapUsd: 1_000e6
        });
    }

    function _setPolicy(address who, RiskTypes.RiskPolicy memory policy) internal {
        vm.prank(who);
        vault.setPolicy(policy);
    }

    /// @dev A clean attestation for `who` buying `tokenOut_`, using their current verifier nonce.
    function _att(address who, address tokenOut_) internal view returns (RiskTypes.RiskAttestation memory) {
        return RiskTypes.RiskAttestation({
            user: who,
            tokenOut: tokenOut_,
            devSniperBps: 420,
            top10Bps: 3100,
            criticalRiskFlags: 0,
            safetyScore: 82,
            macroLiq1hUsd: 42_800_000,
            poolLiquidityUsd: 1_250_000,
            issuedAt: uint64(block.timestamp),
            nonce: verifier.nonces(who)
        });
    }

    function _params(uint256 amountIn) internal view returns (RiskTypes.SwapParams memory) {
        return RiskTypes.SwapParams({
            tokenIn: address(usdc),
            tokenOut: address(tokenX),
            amountIn: amountIn,
            minAmountOut: 0,
            deadline: block.timestamp + 300
        });
    }

    // -------------------------------------------------------------- signing

    /// @dev Independent EIP-712 digest (no external calls, so it is safe to run between expectRevert and the call).
    function _digest(RiskTypes.RiskAttestation memory a) internal view returns (bytes32) {
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("AegisGuard"),
                keccak256("1"),
                block.chainid,
                address(verifier)
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domain, keccak256(abi.encode(TYPEHASH, a))));
    }

    function _sign(RiskTypes.RiskAttestation memory a) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(relayerKey, _digest(a));
        return abi.encodePacked(r, s, v);
    }

    // ---------------------------------------------------------------- calls

    function _swap(address who, RiskTypes.SwapParams memory p, RiskTypes.RiskAttestation memory a)
        internal
        returns (uint256)
    {
        return _swapSig(who, p, a, _sign(a));
    }

    function _swapSig(address who, RiskTypes.SwapParams memory p, RiskTypes.RiskAttestation memory a, bytes memory sig)
        internal
        returns (uint256)
    {
        vm.prank(who);
        return vault.executeProtectedSwap(p, a, sig);
    }

    /// @dev Swap of `amountIn` USDC for tokenX with a clean attestation that tests then mutate.
    function _cleanSwap(uint256 amountIn) internal returns (uint256) {
        return _swap(user, _params(amountIn), _att(user, address(tokenX)));
    }
}
