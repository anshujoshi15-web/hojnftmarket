// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
import {HOJNFTMarketplaceV9} from "./NFTMarketplaceV9.sol";

/// @notice Optional on-chain deadlines. Zero means no expiration.
/// Kind 0 = native ERC721, 1 = token ERC721, 2 = native ERC1155 per seller.
contract HOJNFTMarketplaceV10 is HOJNFTMarketplaceV9 {
    constructor(address treasury) HOJNFTMarketplaceV9(treasury) {}
    function marketplaceVersion() external pure override returns (uint256) { return 10; }

    mapping(address => mapping(uint256 => mapping(uint8 => mapping(address => uint64)))) public listingExpiry;
    event ListingDeadline(address indexed nft, uint256 indexed id, address indexed seller, uint8 kind, uint64 expiresAt);

    function _expired(address nft, uint256 id, uint8 kind, address seller) internal view override returns (bool) {
        uint64 end = listingExpiry[nft][id][kind][seller];
        return end != 0 && block.timestamp >= end;
    }

    function _clearDeadline(address nft, uint256 id, uint8 kind, address seller) internal override {
        delete listingExpiry[nft][id][kind][seller];
    }

    function _deadline(address nft, uint256 id, uint8 kind, uint64 end) private {
        if (end <= block.timestamp) revert InvalidExpiration();
        listingExpiry[nft][id][kind][msg.sender] = end;
        emit ListingDeadline(nft, id, msg.sender, kind, end);
    }

    function listTimed(address nft, uint256[] calldata ids, address payment, uint256[] calldata prices, uint64 end) external {
        if (ids.length == 0) revert EmptyBatch();
        if (ids.length != prices.length) revert ArrayLengthMismatch();
        for (uint256 i; i < ids.length; ++i) {
            if (payment == address(0)) _listItem(msg.sender, nft, ids[i], prices[i]);
            else listTokenItem(nft, ids[i], payment, prices[i]);
            _deadline(nft, ids[i], payment == address(0) ? 0 : 1, end);
        }
    }

    function listTimedEdition(address nft, uint256 id, uint256 quantity, uint256 unitPrice, uint64 end) external {
        listEdition(nft, id, quantity, unitPrice);
        _deadline(nft, id, 2, end);
    }
}
