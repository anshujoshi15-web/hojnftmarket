// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {HOJNFTMarketplaceV8} from "./NFTMarketplaceV8.sol";

contract HOJNFTMarketplaceV9 is HOJNFTMarketplaceV8 {
    constructor(address treasury) HOJNFTMarketplaceV8(treasury) {}

    function marketplaceVersion() external pure override returns (uint256) { return 9; }

    function batchListEditions(
        address nftAddress,
        uint256[] calldata tokenIds,
        uint256[] calldata quantities,
        uint256[] calldata unitPrices
    ) external {
        if (tokenIds.length == 0) revert EmptyBatch();
        if (tokenIds.length != quantities.length || tokenIds.length != unitPrices.length) {
            revert ArrayLengthMismatch();
        }
        for (uint256 i; i < tokenIds.length; ++i) {
            _listEdition(nftAddress, tokenIds[i], quantities[i], unitPrices[i]);
        }
    }
}
