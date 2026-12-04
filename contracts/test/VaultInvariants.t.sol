// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AegisGuardVault} from "../src/AegisGuardVault.sol";
import {CMCRiskVerifier} from "../src/CMCRiskVerifier.sol";
import {RiskTypes} from "../src/libraries/RiskTypes.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {VaultBase} from "./helpers/VaultBase.sol";

/// @dev Plays random sequences of deposits, withdrawals, policy edits and swaps for three users. Reuses the shared
/// fixture helpers (attestation builder and signer) by extending VaultBase and adopting the real contracts.
contract VaultHandler is VaultBase {
    address[3] public actors;
    uint256 public successfulSwaps;
    uint256 public attemptedSwaps;
    uint256 public deposited;
    uint256 public withdrawn;

    constructor(
        CMCRiskVerifier verifier_,
        AegisGuardVault vault_,
        MockERC20 usdc_,
        MockERC20 tokenX_,
        uint256 relayerKey_
    ) {
        verifier = verifier_;
        vault = vault_;
        usdc = usdc_;
        tokenX = tokenX_;
        relayerKey = relayerKey_;
        actors = [makeAddr("alice"), makeAddr("bob"), makeAddr("carol")];
    }

    // Never fuzzed: the invariant test selects only the four actions below.
    function setUp() public pure override {}

    function _actor(uint256 seed) internal view returns (address) {
        return actors[seed % 3];
    }

    function deposit(uint256 seed, uint256 amount) external {
        address who = _actor(seed);
        amount = bound(amount, 1, 5_000e6);
        usdc.mint(who, amount);
        vm.startPrank(who);
        usdc.approve(address(vault), amount);
        vault.deposit(address(usdc), amount);
        vm.stopPrank();
        deposited += amount;
    }

    function withdraw(uint256 seed, uint256 amount) external {
        address who = _actor(seed);
        uint256 balance = vault.balances(who, address(usdc));
        if (balance == 0) return;
        amount = bound(amount, 1, balance);
        vm.prank(who);
        vault.withdraw(address(usdc), amount);
        withdrawn += amount;
    }

    function setPolicy(uint256 seed, uint16 devSniper, uint16 top10, uint8 score, uint256 cap) external {
        RiskTypes.RiskPolicy memory p = RiskTypes.RiskPolicy({
            maxDevSniperBps: uint16(bound(devSniper, 0, 10_000)),
            maxTop10Bps: uint16(bound(top10, 0, 10_000)),
            blockCriticalGoPlus: seed % 2 == 0,
            minSafetyScore: uint8(bound(score, 0, 100)),
            maxMacroLiq1hUsd: 150_000_000,
            minPoolLiquidityUsd: 50_000,
            maxSingleSwapUsd: bound(cap, 1e6, 2_000e6)
        });
        vm.prank(_actor(seed));
        vault.setPolicy(p);
    }

    function swap(uint256 seed, uint256 amount, uint16 devSniper, uint8 flags) external {
        address who = _actor(seed);
        amount = bound(amount, 1, 1_000e6);
        RiskTypes.RiskAttestation memory a = _att(who, address(tokenX));
        a.devSniperBps = uint16(bound(devSniper, 0, 3_000));
        a.criticalRiskFlags = flags % 5 == 0 ? flags : 0;
        bytes memory sig = _sign(a);
        attemptedSwaps += 1;
        vm.prank(who);
        try vault.executeProtectedSwap(_params(amount), a, sig) {
            successfulSwaps += 1;
        } catch {}
    }

    function totalOwed(address token) external view returns (uint256 sum) {
        for (uint256 i = 0; i < 3; i++) {
            sum += vault.balances(actors[i], token);
        }
    }

    function totalNonces() external view returns (uint256 sum) {
        for (uint256 i = 0; i < 3; i++) {
            sum += verifier.nonces(actors[i]);
        }
    }
}

contract VaultInvariantsTest is VaultBase {
    VaultHandler internal handler;

    function setUp() public override {
        super.setUp();
        handler = new VaultHandler(verifier, vault, usdc, tokenX, relayerKey);
        // Give the handler's users a real policy so swaps can succeed as well as revert.
        for (uint256 i = 0; i < 3; i++) {
            vm.prank(handler.actors(i));
            vault.setPolicy(_policy());
        }
        bytes4[] memory selectors = new bytes4[](4);
        selectors[0] = VaultHandler.deposit.selector;
        selectors[1] = VaultHandler.withdraw.selector;
        selectors[2] = VaultHandler.setPolicy.selector;
        selectors[3] = VaultHandler.swap.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
        targetContract(address(handler));
    }

    /// The vault holds exactly the mUSDC it owes: the fixture users plus the handler's users.
    function invariant_usdcHeldEqualsUsdcOwed() public view {
        uint256 owed = handler.totalOwed(address(usdc)) + vault.balances(user, address(usdc))
            + vault.balances(other, address(usdc));
        assertEq(usdc.balanceOf(address(vault)), owed, "vault USDC does not match what it owes");
    }

    /// Swap proceeds are held in full and credited to the swapper, never lost or minted.
    function invariant_outputHeldEqualsOutputOwed() public view {
        assertEq(
            tokenX.balanceOf(address(vault)),
            handler.totalOwed(address(tokenX)),
            "vault output tokens do not match what it owes"
        );
    }

    /// Every successful swap consumed exactly one nonce, and nothing else moves a nonce.
    function invariant_noncesCountSuccessfulSwaps() public view {
        assertEq(handler.totalNonces(), handler.successfulSwaps(), "nonces and successful swaps diverged");
    }

    /// The router never keeps an allowance over a user's funds between calls.
    function invariant_noLingeringRouterAllowance() public view {
        assertEq(usdc.allowance(address(vault), address(router)), 0);
    }
}
