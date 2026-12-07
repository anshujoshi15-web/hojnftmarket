import smartpy as sp


@sp.module
def aura_marketplace():
    fa2_destination: type = sp.record(
        to_=sp.address, token_id=sp.nat, amount=sp.nat
    ).layout(("to_", ("token_id", "amount")))
    fa2_transfer: type = sp.list[
        sp.record(from_=sp.address, txs=sp.list[fa2_destination]).layout(("from_", "txs"))
    ]
    terms: type = sp.record(
        collection=sp.address, token_id=sp.nat, quantity=sp.nat, unit_price=sp.mutez
    ).layout(("collection", ("token_id", ("quantity", "unit_price"))))
    listing: type = sp.record(
        seller=sp.address, terms=terms, fee_bps=sp.nat, treasury=sp.address
    ).layout(("seller", ("terms", ("fee_bps", "treasury"))))

    class AuraMarketplace(sp.Contract):
        def __init__(self, administrator, treasury):
            self.data.administrator = administrator
            self.data.pending_administrator = sp.cast(None, sp.option[sp.address])
            self.data.treasury = treasury
            self.data.fee_bps = sp.nat(200)
            self.data.batch_limit = sp.nat(15)
            self.data.paused = False
            self.data.successor_market = sp.cast(None, sp.option[sp.address])
            self.data.next_listing_id = sp.nat(0)
            self.data.listings = sp.cast(sp.big_map(), sp.big_map[sp.nat, listing])
            self.data.proceeds = sp.cast(sp.big_map(), sp.big_map[sp.address, sp.mutez])

        @sp.private(with_operations=True)
        def transfer_fa2(self, transfer):
            source = sp.contract(fa2_transfer, transfer.collection, entrypoint="transfer").unwrap_some(
                error="INVALID_FA2_TRANSFER"
            )
            sp.transfer(
                [sp.record(from_=transfer.sender, txs=[
                    sp.record(to_=transfer.recipient, token_id=transfer.token_id, amount=transfer.quantity)
                ])],
                sp.mutez(0),
                source,
            )

        @sp.entrypoint
        def list_batch(self, items):
            sp.cast(items, sp.list[terms])
            assert sp.amount == sp.mutez(0), "UNEXPECTED_TEZ"
            assert not self.data.paused, "MARKET_PAUSED"
            assert 0 < sp.len(items), "EMPTY_BATCH"
            assert sp.len(items) <= self.data.batch_limit, "BATCH_TOO_LARGE"
            for item in items:
                assert item.quantity > 0 and item.unit_price > sp.mutez(0), "INVALID_TERMS"
                # Reject listings whose full purchase total cannot fit in mutez.
                total = sp.split_tokens(item.unit_price, item.quantity, 1)
                assert total > sp.mutez(0), "INVALID_TOTAL"
                listing_id = self.data.next_listing_id
                self.data.next_listing_id += 1
                self.data.listings[listing_id] = sp.record(
                    seller=sp.sender, terms=item, fee_bps=self.data.fee_bps, treasury=self.data.treasury
                )
                self.transfer_fa2(sp.record(
                    collection=item.collection, sender=sp.sender, recipient=sp.self_address,
                    token_id=item.token_id, quantity=item.quantity
                ))
                sp.emit(listing_id, tag="aura_listed")

        @sp.entrypoint
        def change_price(self, listing_id, unit_price):
            assert sp.amount == sp.mutez(0), "UNEXPECTED_TEZ"
            assert not self.data.paused, "MARKET_PAUSED"
            order = self.data.listings[listing_id]
            assert order.seller == sp.sender, "SELLER_ONLY"
            assert unit_price > sp.mutez(0), "INVALID_PRICE"
            total = sp.split_tokens(unit_price, order.terms.quantity, 1)
            assert total > sp.mutez(0), "INVALID_TOTAL"
            order.terms.unit_price = unit_price
            self.data.listings[listing_id] = order
            sp.emit(listing_id, tag="aura_price_changed")

        @sp.entrypoint
        def cancel_batch(self, listing_ids):
            sp.cast(listing_ids, sp.list[sp.nat])
            assert sp.amount == sp.mutez(0), "UNEXPECTED_TEZ"
            assert 0 < sp.len(listing_ids) and sp.len(listing_ids) <= 30, "INVALID_BATCH"
            for listing_id in listing_ids:
                order = self.data.listings[listing_id]
                assert order.seller == sp.sender, "SELLER_ONLY"
                del self.data.listings[listing_id]
                self.transfer_fa2(sp.record(
                    collection=order.terms.collection, sender=sp.self_address, recipient=order.seller,
                    token_id=order.terms.token_id, quantity=order.terms.quantity
                ))
                sp.emit(listing_id, tag="aura_cancelled")

        @sp.entrypoint
        def buy(self, listing_id, quantity, expected_unit_price):
            assert not self.data.paused, "MARKET_PAUSED"
            order = self.data.listings[listing_id]
            assert sp.sender != order.seller, "SELF_PURCHASE"
            assert quantity > 0 and quantity <= order.terms.quantity, "INVALID_QUANTITY"
            assert expected_unit_price == order.terms.unit_price, "PRICE_CHANGED"
            total = sp.split_tokens(order.terms.unit_price, quantity, 1)
            assert sp.amount == total, "WRONG_PAYMENT"
            fee = sp.split_tokens(total, order.fee_bps, 10000)
            self.data.proceeds[order.seller] = self.data.proceeds.get(
                order.seller, default=sp.mutez(0)
            ) + (total - fee)
            if fee > sp.mutez(0):
                self.data.proceeds[order.treasury] = self.data.proceeds.get(
                    order.treasury, default=sp.mutez(0)
                ) + fee
            if quantity == order.terms.quantity:
                del self.data.listings[listing_id]
            else:
                order.terms.quantity = sp.as_nat(order.terms.quantity - quantity)
                self.data.listings[listing_id] = order
            self.transfer_fa2(sp.record(
                collection=order.terms.collection, sender=sp.self_address, recipient=sp.sender,
                token_id=order.terms.token_id, quantity=quantity
            ))
            sp.emit(sp.record(listing_id=listing_id, buyer=sp.sender, quantity=quantity, total=total), tag="aura_sale")

        @sp.entrypoint
        def withdraw(self, recipient):
            assert sp.amount == sp.mutez(0), "UNEXPECTED_TEZ"
            balance = self.data.proceeds.get(sp.sender, default=sp.mutez(0))
            assert balance > sp.mutez(0), "NO_PROCEEDS"
            del self.data.proceeds[sp.sender]
            sp.send(recipient, balance)

        @sp.entrypoint
        def configure(self, fee_bps, treasury, batch_limit, paused):
            assert sp.sender == self.data.administrator, "ADMIN_ONLY"
            assert sp.amount == sp.mutez(0), "UNEXPECTED_TEZ"
            assert fee_bps <= 1000, "FEE_ABOVE_CAP"
            assert 0 < batch_limit and batch_limit <= 30, "INVALID_BATCH_LIMIT"
            self.data.fee_bps = fee_bps
            self.data.treasury = treasury
            self.data.batch_limit = batch_limit
            self.data.paused = paused

        @sp.entrypoint
        def set_successor_market(self, successor):
            assert sp.sender == self.data.administrator, "ADMIN_ONLY"
            assert sp.amount == sp.mutez(0), "UNEXPECTED_TEZ"
            self.data.successor_market = successor

        @sp.entrypoint
        def nominate_administrator(self, successor):
            assert sp.sender == self.data.administrator, "ADMIN_ONLY"
            assert sp.amount == sp.mutez(0), "UNEXPECTED_TEZ"
            self.data.pending_administrator = successor

        @sp.entrypoint
        def accept_administration(self):
            assert sp.amount == sp.mutez(0), "UNEXPECTED_TEZ"
            assert self.data.pending_administrator == sp.Some(sp.sender), "NOMINEE_ONLY"
            self.data.administrator = sp.sender
            self.data.pending_administrator = None
