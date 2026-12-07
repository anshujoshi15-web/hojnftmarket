# AURA Marketplace for Tezos Layer 1

This SmartPy contract lists transferable FA2 assets for tez (XTZ). The same entrypoint supports one-of-one NFTs, generative collections, edition quantities, and mixed collections in one batch. The FA2 transfer interface is shared with fungible tokens, so AURA must classify NFT collections separately when displaying listings. Collections with custom transfer restrictions may reject escrow transfers.

## Listing and settlement

1. The seller grants the marketplace FA2 operator permission for each token ID using the collection's `update_operators` entrypoint.
2. The seller calls `list_batch` with each collection address, token ID, quantity, and unit price in mutez. One tez is 1,000,000 mutez. The listed quantities move into escrow. A failed transfer rolls the entire batch back. After the listing confirms, the seller can revoke the marketplace's operator permission for their remaining wallet holdings.
3. The buyer calls `buy` with the listing ID, quantity, and expected unit price and attaches the exact total in tez. Edition listings support partial purchases. The seller and treasury receive separate withdrawable balances. Each can call `withdraw` and supply the payout address.
4. The seller can call `change_price` or use `cancel_batch` to recover unsold quantities. Listing, price-change, cancellation, and sale events are available for indexing. The contract does not pay creator royalties.

## Administration and upgrades

The administrator can change the fee (initially 2%, capped at 10%), treasury, batch listing limit (initially 15, capped at 30), and pause status. Existing listings preserve their original fee and treasury. The administrator transfer requires nomination and acceptance. Use a multisig as administrator for production.

Tezos contract code is fixed at origination. For logic or storage changes, deploy a new marketplace and set its address with `set_successor_market`. Configure AURA to show the new address and to retain access to the old contract for cancellation and withdrawal. Pause the old marketplace to stop new listings and purchases while sellers cancel and relist. The successor address is a discovery pointer. It does not move assets, balances, or operator approvals. Administrators cannot withdraw seller funds or transfer escrowed assets through the admin entrypoints.

## Compile and test

From the repository root, in a Python environment with SmartPy installed:

```sh
python -m pip install smartpy-tezos==0.25.3
SMARTPY_OUTPUT_DIR=/tmp/aura-tezos-build python contracts/tezos/test_marketplace.py
```

Use the Michelson contract emitted for the first origination in the `AuraMarketplace` output directory. Initialize on testnet with the intended administrator and treasury addresses, no pending administrator or successor, empty listings and proceeds maps, listing ID 0, fee 200 basis points, batch limit 15, and trading unpaused. The scenario storage file contains test accounts. Substitute the deployment addresses before originating.

The scenario covers mixed-collection batch listing, rollback on missing FA2 approval, edition purchases, price changes, settlement, pause, cancellation, withdrawal, and administration. Before mainnet, verify gas and wallet behavior against the intended collections on testnet and have the contract independently reviewed.
