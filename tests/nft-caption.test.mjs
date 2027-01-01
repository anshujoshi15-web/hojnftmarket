import test from "node:test";
import assert from "node:assert/strict";
import {loadModule} from "./load-module.mjs";
const {nftCaption}=await loadModule("lib/nft-caption.ts");
const card={title:"MG",collection:"Mergirlz Vol. 2",token:"#77",network:"Polygon",listing:"0.05 WETH"};
test("caption uses actual traits and listing",()=>{
  const post=nftCaption({...card,traits:[{type:"Hair",value:"Burgundy"}]});
  assert.match(post,/Mergirlz Vol. 2/);
  assert.match(post,/Burgundy/);
  assert.match(post,/0.05 WETH/);
  assert.doesNotMatch(nftCaption({...card,checking:true}),/WETH/);
});
test("magazine uses the issue headline and no invented price",()=>{
  const post=nftCaption({title:"The Shib #84 — First Contact",token:"#261754",network:"Shibarium"});
  assert.match(post,/First Contact/);
  assert.doesNotMatch(post,/Listed|BONE/);
});
test("edition caption excludes external links and tags from metadata",()=>{
  const post=nftCaption({...card,title:"Sunset @fake https://example.com",edition:true});
  assert.match(post,/From 0.05 WETH per edition/);
  assert.doesNotMatch(post,/https|@fake/);
});
