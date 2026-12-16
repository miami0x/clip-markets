// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title OptionSlipERC20
/// @notice Standard 18-decimal transferable option slip token (1,000e18 slips = 1 full share).
/// @dev Zero transfer tax and zero transfer hooks for full Uniswap V3 and wallet composability.
contract OptionSlipERC20 is ERC20 {
    bytes32 public immutable trancheId;
    address public immutable factory;
    address public immutable vault;
    address public immutable underlying;
    bool public immutable isCall;
    uint256 public immutable strikeE8;
    uint64 public immutable expiry;

    error OnlyVault();
    error ZeroAddress();
    error InvalidTrancheParams();

    modifier onlyVault() {
        if (msg.sender != vault) revert OnlyVault();
        _;
    }

    constructor(
        string memory name_,
        string memory symbol_,
        bytes32 trancheId_,
        address factory_,
        address vault_,
        address underlying_,
        bool isCall_,
        uint256 strikeE8_,
        uint64 expiry_
    ) ERC20(name_, symbol_) {
        if (factory_ == address(0) || vault_ == address(0) || underlying_ == address(0)) {
            revert ZeroAddress();
        }
        if (trancheId_ == bytes32(0) || strikeE8_ == 0 || expiry_ == 0) {
            revert InvalidTrancheParams();
        }

        trancheId = trancheId_;
        factory = factory_;
        vault = vault_;
        underlying = underlying_;
        isCall = isCall_;
        strikeE8 = strikeE8_;
        expiry = expiry_;
    }

    /// @notice Mints option slips to a buyer or writer. Strictly callable by SlipsVault.
    function mint(address to, uint256 amount) external onlyVault {
        _mint(to, amount);
    }

    /// @notice Burns option slips on early cash-out or post-settlement exercise. Strictly callable by SlipsVault.
    function burnFromVault(address from, uint256 amount) external onlyVault {
        _burn(from, amount);
    }
}
