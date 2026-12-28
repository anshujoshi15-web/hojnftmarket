import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load-module.mjs";

const market="0x"+"1".repeat(40);
const seller="0x"+"2".repeat(40);
const item={seller,nftAddress:"0x"+"3".repeat(40),tokenId:"42",price:"100"};
const {checkNftPurchase}=await loadModule("lib/check-nft-purchase.ts");
function check(overrides){
  const reads={ownerOf:seller,getListing:{seller,price:100n},getApproved:seller,isApprovedForAll:false,...overrides};
  return checkNftPurchase({async readContract({functionName}){
    const result=reads[functionName];
    if(result instanceof Error)throw result;
    return result;
  }},market,item);
}

test("Buy accepts either verified approval during a partial RPC outage",async()=>{
  await check({getApproved:new Error("timeout"),isApprovedForAll:true});
  await check({getApproved:market,isApprovedForAll:new Error("timeout")});
});
test("Buy blocks unverifiable approvals, missing approval, changed owner and changed price",async()=>{
  await assert.rejects(check({getApproved:new Error("timeout")}),/Could not verify/);
  await assert.rejects(check({}),/needs to approve/);
  await assert.rejects(check({ownerOf:market,isApprovedForAll:true}),/no longer available/);
  await assert.rejects(check({getListing:{seller,price:101n},getApproved:market}),/changed/);
});
