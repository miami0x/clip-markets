// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

import {OptionSlipERC20} from "./OptionSlipERC20.sol";
import {ISlipsVault} from "./interfaces/ISlipsInterfaces.sol";

/// @title SlipsFactory
/// @notice Permissionless factory for deploying deterministic OptionSlipERC20 tranches on Robinhood Chain (4663).
contract SlipsFactory is Ownable2Step {
    uint64 public constant MIN_EXPIRY_LEAD_TIME = 1 hours;

    ISlipsVault public immutable vault;

    bytes32[] private _allTranchesCreated;
    mapping(bytes32 => address) private _trancheToken;

    event TrancheCreated(
        bytes32 indexed trancheId,
        address indexed slipToken,
        address indexed underlying,
        address creator,
        string symbol,
        bool isCall,
        uint256 strikeE8,
        uint64 expiry,
        uint256 maxPayoutPerShareE6,
        uint256 initialMarkPriceE8,
        uint256 initialSpotE8,
        bool vaultEnabled
    );

    error ZeroAddress();
    error EmptyMetadata();
    error InvalidExpiry();
    error InvalidStrike();
    error InvalidMaxPayout();
    error InvalidInitialMarkPrice();
    error InvalidInitialSpot();
    error TrancheAlreadyExists();

    constructor(address vault_, address initialOwner_) Ownable(initialOwner_) {
        if (vault_ == address(0) || initialOwner_ == address(0)) revert ZeroAddress();
        vault = ISlipsVault(vault_);
    }

    /// @notice Owner-only creation of a canonical LP-backed option tranche (`vaultEnabled = true`).
    function createCanonicalTranche(
        string calldata name,
        string calldata symbol,
        address underlying,
        bool isCall,
        uint256 strikeE8,
        uint64 expiry,
        uint256 maxPayoutPerShareE6,
        uint256 initialMarkPriceE8,
        uint256 initialSpotE8
    ) external onlyOwner returns (bytes32 trancheId, address slipToken) {
        return _createTranche(
            name,
            symbol,
            underlying,
            isCall,
            strikeE8,
            expiry,
            maxPayoutPerShareE6,
            initialMarkPriceE8,
            initialSpotE8,
            true
        );
    }

    /// @notice Permissionlessly creates a Mode B writer-collateralized tranche (`vaultEnabled = false`).
    ///         Zero access to shared LP vault funds unless promoted via `SlipsVault.setTrancheVaultEnabled`.
    function createTranche(
        string calldata name,
        string calldata symbol,
        address underlying,
        bool isCall,
        uint256 strikeE8,
        uint64 expiry,
        uint256 maxPayoutPerShareE6,
        uint256 initialMarkPriceE8,
        uint256 initialSpotE8
    ) external returns (bytes32 trancheId, address slipToken) {
        return _createTranche(
            name,
            symbol,
            underlying,
            isCall,
            strikeE8,
            expiry,
            maxPayoutPerShareE6,
            initialMarkPriceE8,
            initialSpotE8,
            false
        );
    }

    function _createTranche(
        string calldata name,
        string calldata symbol,
        address underlying,
        bool isCall,
        uint256 strikeE8,
        uint64 expiry,
        uint256 maxPayoutPerShareE6,
        uint256 initialMarkPriceE8,
        uint256 initialSpotE8,
        bool vaultEnabled
    ) internal returns (bytes32 trancheId, address slipToken) {
        if (underlying == address(0)) revert ZeroAddress();
        if (bytes(name).length == 0 || bytes(symbol).length == 0) revert EmptyMetadata();
        if (expiry < block.timestamp + MIN_EXPIRY_LEAD_TIME) revert InvalidExpiry();
        if (strikeE8 == 0) revert InvalidStrike();
        if (maxPayoutPerShareE6 == 0) revert InvalidMaxPayout();
        if (initialSpotE8 == 0) revert InvalidInitialSpot();

        // A slip cannot be priced at or above its maximum possible payout.
        uint256 maxSlipPriceE8 = (maxPayoutPerShareE6 * 100) / 1_000;
        if (initialMarkPriceE8 == 0 || initialMarkPriceE8 >= maxSlipPriceE8) {
            revert InvalidInitialMarkPrice();
        }

        trancheId = keccak256(abi.encode(underlying, isCall, strikeE8, expiry));
        if (_trancheToken[trancheId] != address(0)) revert TrancheAlreadyExists();

        OptionSlipERC20 token = new OptionSlipERC20(
            name, symbol, trancheId, address(this), address(vault), underlying, isCall, strikeE8, expiry
        );
        slipToken = address(token);

        _trancheToken[trancheId] = slipToken;
        _allTranchesCreated.push(trancheId);

        // OptionSlipERC20 constructor has no external callbacks and state is finalized before emission.
        // forge-lint: disable-next-line(reentrancy-events)
        emit TrancheCreated(
            trancheId,
            slipToken,
            underlying,
            msg.sender,
            symbol,
            isCall,
            strikeE8,
            expiry,
            maxPayoutPerShareE6,
            initialMarkPriceE8,
            initialSpotE8,
            vaultEnabled
        );

        vault.registerTranche(
            trancheId,
            slipToken,
            underlying,
            msg.sender,
            symbol,
            isCall,
            strikeE8,
            expiry,
            maxPayoutPerShareE6,
            initialMarkPriceE8,
            initialSpotE8,
            vaultEnabled
        );
    }

    function getTrancheCount() external view returns (uint256) {
        return _allTranchesCreated.length;
    }

    function getAllTrancheIds() external view returns (bytes32[] memory) {
        return _allTranchesCreated;
    }

    function getTrancheToken(bytes32 trancheId) external view returns (address) {
        return _trancheToken[trancheId];
    }
}
