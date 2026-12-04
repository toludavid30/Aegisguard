// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {CMCRiskVerifier} from "../src/CMCRiskVerifier.sol";
import {AegisGuardVault} from "../src/AegisGuardVault.sol";
import {AgentBudgetGuard} from "../src/AgentBudgetGuard.sol";
import {ICMCRiskVerifier} from "../src/interfaces/ICMCRiskVerifier.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockSwapRouter} from "../src/mocks/MockSwapRouter.sol";

/// @title DeploySepolia
/// @notice Deploys and wires the full AegisGuard system plus mock tokens and a mock router to Base Sepolia.
/// @dev Env: `DEPLOYER_PRIVATE_KEY` (read, never logged) and `RELAYER_ADDRESS` (the public address of the
///      key that signs attestations). Run from `contracts/`:
///      `forge script script/DeploySepolia.s.sol:DeploySepolia --rpc-url base_sepolia --broadcast --verify`
///      The deployer remains owner of every contract (verifier, vault, router) so it can rotate the relayer,
///      guard and router later.
contract DeploySepolia is Script {
    uint256 internal constant BASE_SEPOLIA_CHAIN_ID = 84532;

    /// @dev Demo execution rates for the mock router. These price the mock tokens only; risk data comes from CMC.
    uint256 internal constant WETH_RATE_NUM = 1e18; // 1 mUSDC (1e6) -> 1/3000 mWETH
    uint256 internal constant WETH_RATE_DEN = 3_000e6;
    uint256 internal constant DEGEN_RATE_NUM = 100e18; // 1 mUSDC (1e6) -> 100 mDEGEN
    uint256 internal constant DEGEN_RATE_DEN = 1e6;
    uint256 internal constant ROUTER_LIQUIDITY = 1_000_000e18;

    struct Deployment {
        MockERC20 usdc;
        MockERC20 weth;
        MockERC20 degen;
        MockSwapRouter router;
        CMCRiskVerifier verifier;
        AegisGuardVault vault;
        AgentBudgetGuard guard;
    }

    error WrongChain(uint256 chainId);

    /// @notice Entry point for `forge script`.
    function run() external returns (Deployment memory d) {
        if (block.chainid != BASE_SEPOLIA_CHAIN_ID) revert WrongChain(block.chainid);
        uint256 deployerKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address relayer = vm.envAddress("RELAYER_ADDRESS");

        vm.startBroadcast(deployerKey);
        d = deploy(vm.addr(deployerKey), relayer);
        vm.stopBroadcast();

        console2.log("mUSDC            ", address(d.usdc));
        console2.log("mWETH            ", address(d.weth));
        console2.log("mDEGEN           ", address(d.degen));
        console2.log("MockSwapRouter   ", address(d.router));
        console2.log("CMCRiskVerifier  ", address(d.verifier));
        console2.log("AegisGuardVault  ", address(d.vault));
        console2.log("AgentBudgetGuard ", address(d.guard));
    }

    /// @notice Deploys and wires everything. Calls to owner-only functions are made by whoever executes this
    ///         function, so `owner_` must be that account (the broadcaster in `run`).
    /// @param owner_ Owner of the verifier, vault and router.
    /// @param relayer Trusted attestation signer address.
    function deploy(address owner_, address relayer) public returns (Deployment memory d) {
        d.usdc = new MockERC20("Mock USDC", "mUSDC", 6);
        d.weth = new MockERC20("Mock Wrapped Ether", "mWETH", 18);
        d.degen = new MockERC20("Mock Degen", "mDEGEN", 18);
        d.router = new MockSwapRouter(owner_);
        d.verifier = new CMCRiskVerifier(owner_, relayer);
        d.vault = new AegisGuardVault(owner_, ICMCRiskVerifier(address(d.verifier)));
        d.guard = new AgentBudgetGuard(d.vault);

        // Wire.
        d.verifier.setConsumer(address(d.vault), true);
        d.vault.setSwapRouter(address(d.router));
        d.vault.setAllowedInputToken(address(d.usdc), true);
        d.vault.setTrustedAgentGuard(address(d.guard));

        // Seed the mock router.
        d.router.setRate(address(d.usdc), address(d.weth), WETH_RATE_NUM, WETH_RATE_DEN);
        d.router.setRate(address(d.usdc), address(d.degen), DEGEN_RATE_NUM, DEGEN_RATE_DEN);
        d.weth.mint(address(d.router), ROUTER_LIQUIDITY);
        d.degen.mint(address(d.router), ROUTER_LIQUIDITY);
    }
}
