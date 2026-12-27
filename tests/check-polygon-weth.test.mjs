import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load-module.mjs";

const { checkPolygonWeth } = await loadModule("lib/check-polygon-weth.ts");
const market = "0x" + "1".repeat(40);
const offline = async () => { throw new Error("RPC offline"); };

test("server confirms WETH when browser RPC is down", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({marketplaceAddress:market,allowed:true}));
  assert.equal(await checkPolygonWeth(offline), true);
  assert.equal(await checkPolygonWeth(offline, market), true);
});
test("direct check recovers from a server outage", async t => {
  t.mock.method(globalThis, "fetch", async url => url.includes("indexer")
    ? Response.json({configured:true,marketplaceAddress:market}) : Response.error());
  assert.equal(await checkPolygonWeth(async address => address===market),true);
  await assert.rejects(checkPolygonWeth(offline), /RPC offline/);
});
test("submission honors a denial and rejects mismatched server data", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({marketplaceAddress:"0x"+"2".repeat(40),allowed:true}));
  assert.equal(await checkPolygonWeth(async()=>false,market),false);
  await assert.rejects(checkPolygonWeth(offline,market),/Invalid marketplace/);
});
