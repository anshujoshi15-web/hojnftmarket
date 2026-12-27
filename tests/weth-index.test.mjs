import test from "node:test";
import assert from "node:assert/strict";
import {encodeAbiParameters,encodeEventTopics,parseAbiParameters} from "viem";
import { loadModule } from "./load-module.mjs";
const {decodeMarketplaceLogs,replayEvents,eventStatements}=await loadModule("lib/marketplace-index.ts");
const {marketplaceAbi,polygonWeth}=await loadModule("lib/marketplace-abi.ts");
test("Polygon WETH orders have independent native and token lifecycles",()=>{
  const seller="0x"+"1".repeat(40), nftAddress="0x"+"2".repeat(40);
  const logs=["TokenItemListed","TokenItemCanceled"].map((eventName,i)=>({
    topics:encodeEventTopics({abi:marketplaceAbi,eventName,args:{nftAddress,tokenId:7n,paymentToken:polygonWeth}}),
    data:i?encodeAbiParameters(parseAbiParameters("address"),[seller]):encodeAbiParameters(parseAbiParameters("address,uint256"),[seller,123n]),
    blockNumber:"0x11",logIndex:"0x"+i,transactionHash:"0x"+"3".repeat(64),
  }));
  const events=decodeMarketplaceLogs(137,logs);
  assert.equal(events.length,2);
  assert.equal(decodeMarketplaceLogs(1,logs).length,0);
  const native={...events[0],currency:undefined,price:"77"};
  const {listings}=replayEvents([native,events[0]]);
  assert.equal(listings.find(item=>item.currency==="WETH").price,"123");
  assert.deepEqual(replayEvents([native,...events]).listings.map(x=>x.price),["77"]);
  const statements=eventStatements({prepare:()=>({bind:(...args)=>args})},"market",events);
  assert.ok(statements.every(args=>args.includes("market:WETH")));
});
