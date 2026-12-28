import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load-module.mjs";

const owner="0x06753AC9405c473324655EB1174d79471745564B";
const contract="0x007Bbf85988cAF18Cf4222C9214e4fa019b3e002";
const request=new Request(`http://localhost/api/wallet-nfts?owner=${owner}&chainId=109`);

test("wallet holdings retries a throttled explorer and keeps NFT metadata",async()=>{
  const {GET}=await loadModule("app/api/wallet-nfts/route.ts");
  const originalFetch=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async()=>{
    calls++;
    if(calls===1)return new Response("rate limited",{status:429});
    return Response.json({items:[{id:"42",value:"1",token_type:"ERC-721",token:{address_hash:contract,name:"Shib Magazine Covers",type:"ERC-721"},metadata:{name:"Cover #42",image:"ipfs://QmdWc6vGdmZGNAy5TAPX6DEqsL2QH6ua1DRDrNPqnXeXdG/42.png"}}],next_page_params:null});
  };
  try{
    const response=await GET(request);
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(body.complete,true);
    assert.equal(calls,2);
    assert.equal(body.nfts.length,1);
    assert.equal(body.nfts[0].tokenId,"42");
    assert.equal(body.nfts[0].collection,"Shib Magazine Covers");
    const image=new URL(body.nfts[0].imageUrl,request.url);
    assert.equal(image.pathname,"/api/nft-image");
    assert.equal(image.searchParams.get("edition"),"1");
    assert.equal(body.nfts[0].name,"The Shib #1 — Introducing The Shib");
  }finally{globalThis.fetch=originalFetch;}
});

test("wallet holdings keep a partial page but never label it complete",async()=>{
  const {GET}=await loadModule("app/api/wallet-nfts/route.ts");
  const originalFetch=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async()=>{
    calls++;
    if(calls===1)return Response.json({items:[{id:"42",token:{address_hash:contract,name:"Magazine"}}],next_page_params:{token_id:"42",items_count:50}});
    return new Response("provider failed",{status:403});
  };
  try{
    const response=await GET(request);
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(body.complete,false);
    assert.equal(body.nfts.length,1);
    assert.ok(body.warnings.length>0);
  }finally{globalThis.fetch=originalFetch;}
});

test("Cronos accepts an empty completed Blockscout page without a recent-only scan",async t=>{
  const {GET}=await loadModule("app/api/wallet-nfts/route.ts");
  const calls=t.mock.method(globalThis,"fetch",async()=>Response.json({items:[],next_page_params:null}));
  const response=await GET(new Request(request.url.replace("109","25")));
  assert.equal((await response.json()).complete,true);
  assert.equal(calls.mock.callCount(),1);
  assert.equal(new URL(calls.mock.calls[0].arguments[0]).hostname,"cronos.blockscout.com");
});

test("BNB paginates older ERC721 and ERC1155 holdings with balances",async t=>{
  const {GET}=await loadModule("app/api/wallet-nfts/route.ts");
  t.mock.method(globalThis,"fetch",async input=>{
    const url=new URL(input);
    assert.equal(url.hostname,"bnb-mainnet.g.alchemy.com");
    const next=url.searchParams.get("pageKey")==="second";
    return Response.json({pageKey:next?null:"second",ownedNfts:[{
      contract:{address:contract},tokenId:next?"0x12":"0x11",
      tokenType:next?"ERC1155":"ERC721",balance:next?"4":"1"
    }]});
  });
  const body=await (await GET(new Request(request.url.replace("109","56")))).json();
  assert.equal(body.complete,true);
  assert.deepEqual(body.nfts.map(n=>[n.tokenId,n.quantity]),[["17","1"],["18","4"]]);
});

test("Cronos wallet holdings use paginated indexed collections without a false completeness claim",async()=>{
  const {GET}=await loadModule("app/api/wallet-nfts/route.ts");
  const originalFetch=globalThis.fetch;
  const pages=[];
  globalThis.fetch=async input=>{
    const url=new URL(input);
    if(url.hostname==="cronos.blockscout.com")return new Response(null,{status:503});
    assert.equal(url.hostname,"api.ebisusbay.com");
    assert.equal(url.searchParams.get("blacklist"),"0,1,4");
    const page=Number(url.searchParams.get("page"));pages.push(page);
    return Response.json({page,totalPages:2,totalCount:2,nfts:[{
      nftId:String(page),nftAddress:contract,chain:25,owner:owner.toLowerCase(),burnt:false,
      is1155:page===2,balance:page===2?"3":undefined,name:`Cronos #${page}`,
      image:"ipfs://bafyexample/image.png",collectionName:"Cronos Collection",
    }]});
  };
  try{
    const response=await GET(new Request(`http://localhost/api/wallet-nfts?owner=${owner}&chainId=25`));
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(body.coverage,"indexed-collections");
    assert.equal(body.complete,false);
    assert.deepEqual(pages,[1,2]);
    assert.deepEqual(body.nfts.map(nft=>[nft.tokenId,nft.tokenType,nft.quantity]),[["1","ERC-721","1"],["2","ERC-1155","3"]]);
  }finally{globalThis.fetch=originalFetch;}
});

test("Cronos falls back to supported RPC log windows when indexed collections are empty",async()=>{
  const {GET}=await loadModule("app/api/wallet-nfts/route.ts");
  const originalFetch=globalThis.fetch;
  let logQueries=0;
  globalThis.fetch=async (input,options)=>{
    if(String(input).includes("api.ebisusbay.com"))return Response.json({page:1,totalPages:1,totalCount:0,nfts:[]});
    const request=JSON.parse(options.body);
    if(request.method==="eth_blockNumber")return Response.json({jsonrpc:"2.0",id:1,result:"0x5000"});
    if(request.method==="eth_getLogs"){
      logQueries++;
      const [from,to]=[request.params[0].fromBlock,request.params[0].toBlock].map(value=>Number(BigInt(value)));
      assert.ok(to-from<2000);
      return Response.json({jsonrpc:"2.0",id:1,result:logQueries===1?[{address:contract,topics:["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef","0x"+"0".repeat(64),"0x"+owner.slice(2).toLowerCase().padStart(64,"0"),"0x"+"0".repeat(63)+"7"]}]:[]});
    }
    if(request.method==="eth_call")return Response.json({jsonrpc:"2.0",id:1,result:"0x"+owner.slice(2).toLowerCase().padStart(64,"0")});
    throw new Error(`Unexpected RPC method ${request.method}`);
  };
  try{
    const response=await GET(new Request(`http://localhost/api/wallet-nfts?owner=${owner}&chainId=25`));
    const body=await response.json();
    assert.equal(response.status,200);
    assert.equal(body.complete,false);
    assert.ok(logQueries>1&&logQueries<=11);
    assert.deepEqual(body.nfts.map(nft=>nft.tokenId),["7"]);
  }finally{globalThis.fetch=originalFetch;}
});

function mockWalletRpc(t, respond){
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    if(!options?.body)return new Response("Explorer down",{status:530});
    const payload=JSON.parse(options.body);
    const reply=({id,method,params})=>({jsonrpc:"2.0",id,result:respond(method,params)});
    return Response.json(Array.isArray(payload)?payload.map(reply):reply(payload));
  });
}
const word=value=>"0x"+BigInt(value).toString(16).padStart(64,"0");

test("profile enumerates magazine covers directly while the explorer is offline",async t=>{
  const {GET}=await loadModule("app/api/wallet-nfts/route.ts");
  mockWalletRpc(t,(method,params)=>{
    if(method==="eth_blockNumber")return "0x100";
    const {data,to}=params[0];
    assert.equal(to.toLowerCase(),contract.toLowerCase());
    assert.equal(params[1],"0x100");
    if(data.startsWith("0x70a08231"))return word(102);
    assert.ok(data.startsWith("0x2f745c59"));
    return word(BigInt("0x"+data.slice(-64))+250004n);
  });
  const url=request.url+"&view=compact&magazine=1";
  const page=await (await GET(new Request(url))).json();
  assert.equal(page.nfts.length,100);
  assert.equal(page.nextOffset,100);
  const last=await (await GET(new Request(url+"&offset=100"))).json();
  assert.equal(last.nextOffset,null);
  assert.deepEqual(last.nfts.map(n=>n.tokenId),["250104","250105"]);
  assert.equal(last.nfts[0].collection,"Shib Magazine Covers");
  assert.match(last.nfts[0].imageUrl,/tokenId=250104/);
});

test("Shibarium fallback deduplicates incoming transfers and checks current holders and balances",async t=>{
  const {GET}=await loadModule("app/api/wallet-nfts/route.ts");
  mockWalletRpc(t,(method,params)=>{
    if(method==="eth_blockNumber")return "0x400000";
    const filter=params[0];
    if(method==="eth_getLogs"){
      assert.ok(BigInt(filter.toBlock)-BigInt(filter.fromBlock)<1000000n);
      if(Array.isArray(filter.topics[0]))return [{address:contract,topics:[filter.topics[0][0],word(0),word(0),word(owner)],data:word(3)+word(5).slice(2)}];
      return [1,1,2].map(id=>({address:contract,topics:[filter.topics[0],word(0),word(owner),word(id)],data:"0x"}));
    }
    return filter.data.startsWith("0x00fdd58e")?word(2):word(filter.data.endsWith("1")?owner:contract);
  });
  const page=await (await GET(new Request(request.url+"&paged=1&before=1999999"))).json();
  assert.equal(page.complete,true);
  assert.deepEqual(page.nfts.map(n=>[n.tokenId,n.quantity]).sort(),[["1","1"],["3","2"]]);
});

test("all networks recover ERC721 and batch ERC1155 holdings with a history cursor", async t=>{
  const {GET}=await loadModule("app/api/wallet-nfts/route.ts");
  const {marketplaceChains}=await loadModule("lib/marketplace-chains.ts");
  const {encodeAbiParameters}=await import("viem");
  mockWalletRpc(t,(method,params)=>{
    if(method==="eth_blockNumber")return "0x2000000";
    const f=params[0];
    if(method==="eth_getLogs"){
      if(Array.isArray(f.topics[0]))return [{
        address:contract, topics:[f.topics[0][1],word(0),word(0),word(owner)],
        data:encodeAbiParameters([{type:"uint256[]"},{type:"uint256[]"}],[[3n,4n],[5n,1n]])
      }];
      return [{address:contract,topics:[f.topics[0],word(0),word(owner),word(42)],data:"0x"}];
    }
    if(method==="eth_call")return f.data.startsWith("0x00fdd58e")?word(f.data.endsWith("3")?2:0):word(owner);
    throw new Error(method);
  });
  for(const id of Object.keys(marketplaceChains)){
    const res=await GET(new Request(request.url.replace("109",id)+"&view=compact&paged=1&before=latest"));
    const page=await res.json();
    assert.deepEqual(page.nfts.map(n=>[n.tokenId,n.quantity]).sort(),[["3","2"],["42","1"]],id);
    assert.equal(page.complete,false);
    assert.equal(page.partialScan,false);
    assert.ok(BigInt(page.nextBlock)<0x2000000n);
  }
});
