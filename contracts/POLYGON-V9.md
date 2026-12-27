# Polygon WETH batch rollout

1. Test on a local chain or testnet and review the contract before production. Compile Polygon-AURA-V9.sol in Remix with Solidity 0.8.36, Shanghai, optimization enabled and 200 runs. Choose HOJNFTMarketplaceV9. The repository source is contracts/NFTMarketplaceV9.sol.
2. Deploy on Polygon (137) with the intended treasury address as the constructor argument. Verify the address with the treasury owner. The treasury receives marketplace fees and controls payment tokens. Save the deployment address and block.
3. From that treasury, call setAllowedPaymentToken(0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619, true). Verify marketplaceVersion() returns 9, HOUSE_TREASURY() matches, and allowedPaymentTokens for Polygon WETH returns true.
4. Deploy the updated frontend and server together. Set the following production variables after confirming WETH is enabled.

```
POLYGON_MARKETPLACE_ADDRESS=0xCF14F423F89131489790758A564a071C4DEe2d33
POLYGON_MARKETPLACE_DEPLOY_BLOCK=99791855
POLYGON_LEGACY_MARKETPLACE_ADDRESS=0x77eD6097BF531c6ec3759Bd915858D5854057828
POLYGON_LEGACY_MARKETPLACE_DEPLOY_BLOCK=94642898
```

The legacy slot above points to V8. Check for older V7 listings before switching because the app has only one legacy slot. Existing orders, balances and approvals stay on their original contracts. Cancel duplicate listings on earlier markets before relisting. Access a V8 item at /nft/137/CONTRACT/TOKEN_ID?legacy=1 after the switch.

5. Verify /api/indexer?chainId=137&view=config and /api/polygon-weth point to V9. Review the wallet simulation for two ERC-721s from one collection. Expect a separate collection approval for V9 if needed, then one batchListTokenItems transaction. Check both TokenItemListed events. Gas depends on batch size. The sale fee is unchanged.
