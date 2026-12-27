// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {HOJNFTMarketplaceV8} from "./NFTMarketplaceV8.sol";

/// @notice Atomic ERC-721 listings in a single treasury-approved payment token.
contract HOJNFTMarketplaceV9 is HOJNFTMarketplaceV8 {
    constructor(address treasury) HOJNFTMarketplaceV8(treasury) {}

    function marketplaceVersion() external pure virtual override returns (uint256) { return 9; }

    function batchListTokenItems(
        address nftAddress,
        uint256[] calldata tokenIds,
        address paymentToken,
        uint256[] calldata prices
    ) external {
        if (tokenIds.length == 0) revert EmptyBatch();
        if (tokenIds.length != prices.length) revert ArrayLengthMismatch();
        for (uint256 i; i < tokenIds.length; ++i) {
            // Internal dispatch preserves msg.sender and V6 approval, pricing and event checks.
            listTokenItem(nftAddress, tokenIds[i], paymentToken, prices[i]);
        }
    }
}
