# AegisGuard contracts

Foundry workspace (solc 0.8.24, optimizer runs 200). Run from this directory: `forge build`, `forge test --gas-report`.

- `src/CMCRiskVerifier.sol`: verifies and consumes EIP-712 risk attestations.
- `src/libraries/RiskTypes.sol`: shared structs and `criticalRiskFlags` bit constants.
- `src/interfaces/ISwapRouter.sol`: minimal router surface used by the vault.
- `src/mocks/`: `MockERC20` and `MockSwapRouter`.

**The contracts in `src/mocks/` are testnet-only and are never deployed to mainnet.** `MockERC20` has an open `mint`, and `MockSwapRouter` swaps at a fixed owner-set rate.
