import smartpy as sp
from smartpy.templates.fa2_lib import main as fa2

from AuraMarketplace import aura_marketplace


@sp.add_test()
def test_marketplace():
    scenario = sp.test_scenario("AuraMarketplace", [aura_marketplace, fa2])
    admin = sp.test_account("Administrator")
    seller = sp.test_account("Seller")
    buyer = sp.test_account("Buyer")
    treasury = sp.test_account("Treasury")
    next_admin = sp.test_account("Next administrator")
    market = aura_marketplace.AuraMarketplace(admin.address, treasury.address)
    scenario += market

    metadata = sp.big_map()
    token_metadata = [{"decimals": sp.bytes("0x30")}]
    nft = fa2.Nft(metadata, {0: seller.address}, token_metadata)
    edition = fa2.Fungible(metadata, {(seller.address, 0): 5}, token_metadata)
    scenario += nft
    scenario += edition
    operator = sp.variant.add_operator(sp.record(owner=seller.address, operator=market.address, token_id=0))
    nft.update_operators([operator], _sender=seller)
    single = sp.record(collection=nft.address, token_id=0, quantity=1, unit_price=sp.tez(10))
    multiple = sp.record(collection=edition.address, token_id=0, quantity=5, unit_price=sp.tez(2))

    market.list_batch([single, multiple], _sender=seller, _valid=False, _exception="FA2_NOT_OPERATOR")
    scenario.verify(market.data.next_listing_id == 0)
    scenario.verify(nft.data.ledger[0] == seller.address)
    edition.update_operators([operator], _sender=seller)
    market.list_batch([single, multiple], _sender=seller)
    scenario.verify(nft.data.ledger[0] == market.address)
    scenario.verify(edition.data.ledger[(market.address, 0)] == 5)

    market.configure(fee_bps=500, treasury=next_admin.address, batch_limit=1, paused=False,
                     _sender=buyer, _valid=False, _exception="ADMIN_ONLY")
    market.configure(fee_bps=500, treasury=next_admin.address, batch_limit=1, paused=False, _sender=admin)
    market.list_batch([single, multiple], _sender=seller, _valid=False, _exception="BATCH_TOO_LARGE")
    market.change_price(listing_id=1, unit_price=sp.tez(3), _sender=seller)
    market.buy(listing_id=1, quantity=2, expected_unit_price=sp.tez(2), _amount=sp.tez(4),
               _sender=buyer, _valid=False, _exception="PRICE_CHANGED")
    market.buy(listing_id=1, quantity=2, expected_unit_price=sp.tez(3), _amount=sp.tez(5),
               _sender=buyer, _valid=False, _exception="WRONG_PAYMENT")
    market.buy(listing_id=1, quantity=2, expected_unit_price=sp.tez(3), _amount=sp.tez(6), _sender=buyer)
    scenario.verify(edition.data.ledger[(buyer.address, 0)] == 2)
    scenario.verify(market.data.listings[1].terms.quantity == 3)
    scenario.verify(market.data.proceeds[treasury.address] == sp.mutez(120000))
    scenario.verify(market.data.proceeds[seller.address] == sp.mutez(5880000))

    market.buy(listing_id=0, quantity=1, expected_unit_price=sp.tez(10), _amount=sp.tez(10), _sender=buyer)
    scenario.verify(nft.data.ledger[0] == buyer.address)
    scenario.verify(~market.data.listings.contains(0))

    market.configure(fee_bps=500, treasury=next_admin.address, batch_limit=1, paused=True, _sender=admin)
    market.buy(listing_id=1, quantity=1, expected_unit_price=sp.tez(3), _amount=sp.tez(3),
               _sender=buyer, _valid=False, _exception="MARKET_PAUSED")
    market.cancel_batch([1], _sender=buyer, _valid=False, _exception="SELLER_ONLY")
    market.cancel_batch([1], _sender=seller)
    scenario.verify(edition.data.ledger[(seller.address, 0)] == 3)
    market.withdraw(seller.address, _sender=seller)
    market.withdraw(treasury.address, _sender=treasury)
    scenario.verify(market.balance == sp.mutez(0))

    market.nominate_administrator(sp.Some(next_admin.address), _sender=admin)
    market.accept_administration(_sender=buyer, _valid=False, _exception="NOMINEE_ONLY")
    market.accept_administration(_sender=next_admin)
    market.set_successor_market(sp.Some(edition.address), _sender=next_admin)
    scenario.verify(market.data.successor_market == sp.Some(edition.address))
