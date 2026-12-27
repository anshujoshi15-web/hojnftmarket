import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load-module.mjs";
const {collectionOrder, collectionSorts} = await loadModule("lib/collection-sort.ts");

test("collection sorts preserve wei precision, last sale, active bids and missing values",()=>{
  const items = ["1","2","3"].map((tokenId,i)=>({
    listing:{tokenId,createdBlock:i,price:String(2n**64n+BigInt(i))},
    traits:[{type:"Color",value:i===1?"Gold":"Pink"}],
  }));
  const sales = [["1","50",1],["1","2",3],["2","3",2]].map(([tokenId,price,blockNumber])=>({
    tokenId,price,blockNumber,logIndex:0,eventType:"sold",
  }));
  const offers = [{tokenId:"1",amount:"9",status:"active",expiresAt:1},{tokenId:"2",amount:"1",status:"active",expiresAt:4102444800}];
  const history = {"1":{created:7,transfer:10},"2":{created:8,transfer:9}};
  const expected = {price:"123",price_desc:"321",rare:"231",common:"312",recent:"321",highSale:"213",lowSale:"123",offer:"231",transfer:"123",created:"213",oldest:"123",sold:"123"};
  for (const mode of Object.keys(collectionSorts)) {
    const {compare}=collectionOrder(items,sales,offers,history,mode);
    assert.equal([...items].sort(compare).map(i=>i.listing.tokenId).join(""),expected[mode],mode);
  }
});
