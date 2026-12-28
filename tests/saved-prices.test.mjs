import test from "node:test";
import assert from "node:assert/strict";
import {loadModule} from "./load-module.mjs";
const {createLocalMarketplaceDb}=await loadModule("lib/local-marketplace-db.ts");
const {rememberPrices,savedPrices}=await loadModule("lib/saved-prices.ts");

test("marketplace changes retain exact non-executable prices for each seller and currency",async()=>{
  const db=createLocalMarketplaceDb(":memory:");
  await db.batch([
    db.prepare("CREATE TABLE aura_saved_prices (chain INTEGER,asset TEXT PRIMARY KEY,block INTEGER,data TEXT)"),
    db.prepare("CREATE TABLE marketplace_verified_snapshots (scope TEXT PRIMARY KEY,data TEXT)"),
  ]);
  const native={id:"order",chainId:137,nftAddress:"0xAAA",seller:"0xSeller",tokenId:"123456789012345678901234567890",price:"780000000000000000001",updatedBlock:80};
  const weth={...native,currency:"WETH",price:"50000000000000000"};
  const edition={...native,tokenType:"ERC-1155",seller:"0xOther",price:"99"};
  await rememberPrices(db,[weth,edition,{...native,chainId:109}]);
  await db.batch([db.prepare("INSERT INTO marketplace_verified_snapshots VALUES (?,?)").bind("marketplace:v3:137:0xold",JSON.stringify({listings:[native],tokenListings:[weth]}))]);
  const saved=await savedPrices(db,137,"0xnew",[]);
  assert.deepEqual(saved.map(x=>x.price).sort(),[native.price,weth.price,edition.price].sort());
  assert.ok(saved.every(x=>!("id" in x)&&x.chainId===137));
  await rememberPrices(db,[{...native,price:"999",updatedBlock:100},native]);
  const active=await savedPrices(db,137,"0xnew",[native]);
  assert.deepEqual(active.map(x=>x.price).sort(),[weth.price,edition.price].sort());
  assert.equal((await savedPrices(db,137,"0xthird",[]))[0].price,"999");
});
