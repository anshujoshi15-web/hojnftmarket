import test from "node:test";
import assert from "node:assert/strict";
import {loadModule} from "./load-module.mjs";
const {toPriceHistoryPoints,groupPriceHistory}=await loadModule("lib/nft-price-history.ts");

test("Polygon history separates saved WETH scopes, decoded WETH sales and native prices",()=>{
  const scope="marketplace:v3:137:0x1234";
  const base={eventType:"listed",price:"50000000000000000",chainId:137,logIndex:0};
  const points=toPriceHistoryPoints([
    {...base,blockNumber:3,eventType:"sold",currency:"WETH"},
    {...base,blockNumber:2,scope:scope+":WETH"},
    {...base,blockNumber:1,scope},
  ],"POL");
  assert.deepEqual(points.map(p=>p.currency),["POL","WETH","WETH"]);
  assert.equal(points[1].price,"50000000000000000");
  assert.deepEqual(groupPriceHistory(points).map(([c,g])=>[c,g.length]),[["POL",1],["WETH",2]]);
});
