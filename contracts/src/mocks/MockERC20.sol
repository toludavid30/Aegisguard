// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MockERC20
/// @notice Testnet-only ERC-20 with open minting and configurable decimals.
/// @dev NEVER deploy to mainnet: anyone can mint unlimited supply.
contract MockERC20 is ERC20 {
    uint8 private immutable _DECIMALS;

    /// @param name_ Token name.
    /// @param symbol_ Token symbol.
    /// @param decimals_ Token decimals (e.g. 6 for mUSDC).
    constructor(string memory name_, string memory symbol_, uint8 decimals_) ERC20(name_, symbol_) {
        _DECIMALS = decimals_;
    }

    /// @inheritdoc ERC20
    function decimals() public view override returns (uint8) {
        return _DECIMALS;
    }

    /// @notice Mints `amount` tokens to `to`. Unrestricted by design (testnet faucet).
    /// @param to Recipient of the new tokens.
    /// @param amount Amount to mint, in base units.
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
