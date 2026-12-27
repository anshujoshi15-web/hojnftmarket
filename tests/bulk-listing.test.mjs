import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import solc from "solc";
import {createPublicClient,createWalletClient,custom,parseEther,getAddress,decodeEventLog} from "viem";

const require=createRequire(import.meta.url);
let ganache;
try{ganache=require("ganache");}catch{ganache=require("../work/evm-runtime/node_modules/ganache");}
const files=["NFTMarketplace.sol","NFTMarketplaceV4.sol","NFTMarketplaceV5.sol","NFTMarketplaceV6.sol","NFTMarketplaceV7.sol","NFTMarketplaceV8.sol","NFTMarketplaceV9.sol","NFTMarketplaceV10.sol"];
const sources=Object.fromEntries(files.map(name=>[name,{content:readFileSync(`contracts/${name}`,"utf8")} ]));
sources["TestNFT.sol"]={content:`// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract TestNFT {
  mapping(uint256=>address) public ownerOf;
  mapping(uint256=>address) public getApproved;
  mapping(address=>mapping(address=>bool)) public isApprovedForAll;
  function mint(address to,uint256 id) external {ownerOf[id]=to;}
  function setApprovalForAll(address operator,bool approved) external {isApprovedForAll[msg.sender][operator]=approved;}
  function safeTransferFrom(address from,address to,uint256 id) external {require(ownerOf[id]==from && isApprovedForAll[from][msg.sender]);ownerOf[id]=to;}
  function supportsInterface(bytes4 id) external pure returns(bool){return id==0x80ac58cd || id==0x01ffc9a7;}
}`};
sources["TestEdition.sol"]={content:`// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
contract TestEdition {
  mapping(address=>mapping(uint256=>uint256)) public balanceOf;
  mapping(address=>mapping(address=>bool)) public isApprovedForAll;
  function mint(address to,uint256 id,uint256 quantity) external {balanceOf[to][id]+=quantity;}
  function setApprovalForAll(address operator,bool approved) external {isApprovedForAll[msg.sender][operator]=approved;}
  function supportsInterface(bytes4 id) external pure returns(bool){return id==0xd9b67a26||id==0x01ffc9a7;}
}`};
const output=JSON.parse(solc.compile(JSON.stringify({language:"Solidity",sources,settings:{evmVersion:"shanghai",optimizer:{enabled:true,runs:200},outputSelection:{"*":{"*":["abi","evm.bytecode.object"]}}}}),{import:path=>{try{return {contents:readFileSync(`node_modules/${path}`,"utf8")};}catch{return {error:`Missing ${path}`};}}}));
assert.deepEqual((output.errors??[]).filter(error=>error.severity==="error"),[]);
const marketplace=output.contracts["NFTMarketplaceV8.sol"].HOJNFTMarketplaceV8;
const nft=output.contracts["TestNFT.sol"].TestNFT;
const edition=output.contracts["TestEdition.sol"].TestEdition;

test("V8 lists a collection selection atomically in one marketplace transaction",async()=>{
  const provider=ganache.provider({logging:{quiet:true},wallet:{totalAccounts:3},chain:{hardfork:"shanghai"}});
  const publicClient=createPublicClient({transport:custom(provider),pollingInterval:10});
  const wallet=createWalletClient({transport:custom(provider)});
  const [seller,other]=await wallet.getAddresses();
  const receipt=async hash=>publicClient.waitForTransactionReceipt({hash,pollingInterval:10});
  const deploy=async(artifact,args=[])=>{
    const result=await receipt(await wallet.deployContract({abi:artifact.abi,bytecode:`0x${artifact.evm.bytecode.object}`,args,account:seller,gas:8000000n,chain:null}));
    assert.equal(result.status,"success");return result.contractAddress;
  };
  const market=await deploy(marketplace,[other]),collection=await deploy(nft);
  const send=async(address,abi,functionName,args,account=seller)=>{
    const hash=await wallet.writeContract({address,abi,functionName,args,account,gas:3000000n,chain:null});
    const result=await receipt(hash);
    if(result.status!=="success") throw new Error("Transaction reverted");
    return result;
  };
  try{
    await send(collection,nft.abi,"mint",[seller,1n]);
    await send(collection,nft.abi,"mint",[seller,2n]);
    await send(collection,nft.abi,"mint",[other,3n]);
    assert.equal(await publicClient.readContract({address:market,abi:marketplace.abi,functionName:"marketplaceVersion"}),8n);
    await assert.rejects(()=>send(market,marketplace.abi,"batchList",[collection,[1n,2n],[parseEther("1"),parseEther("2")]]));
    await send(collection,nft.abi,"setApprovalForAll",[market,true]);
    const listed=await send(market,marketplace.abi,"batchList",[collection,[1n,2n],[parseEther("1"),parseEther("2")]]);
    assert.equal(listed.status,"success");
    assert.equal(listed.logs.filter(log=>{try{return decodeEventLog({abi:marketplace.abi,data:log.data,topics:log.topics}).eventName==="ItemListed";}catch{return false;}}).length,2);
    assert.equal((await publicClient.readContract({address:market,abi:marketplace.abi,functionName:"getListing",args:[collection,1n]})).price,parseEther("1"));
    await assert.rejects(()=>send(market,marketplace.abi,"batchList",[collection,[1n,3n],[parseEther("4"),parseEther("5")]]));
    assert.equal((await publicClient.readContract({address:market,abi:marketplace.abi,functionName:"getListing",args:[collection,1n]})).price,parseEther("1"));
  }finally{await provider.disconnect();}
});

test("V8 lists several ERC-1155 editions with one approval and separate listing transactions",async()=>{
  const provider=ganache.provider({logging:{quiet:true},wallet:{totalAccounts:2},chain:{hardfork:"shanghai"}});
  const client=createPublicClient({transport:custom(provider),pollingInterval:10});
  const wallet=createWalletClient({transport:custom(provider)});
  const [seller,treasury]=await wallet.getAddresses();
  const receipt=async hash=>client.waitForTransactionReceipt({hash,pollingInterval:10});
  const deploy=async artifact=>{
    const result=await receipt(await wallet.deployContract({abi:artifact.abi,bytecode:`0x${artifact.evm.bytecode.object}`,args:artifact===marketplace?[treasury]:[],account:seller,gas:8000000n,chain:null}));
    assert.equal(result.status,"success");return result.contractAddress;
  };
  const send=async(address,abi,functionName,args)=>{
    const result=await receipt(await wallet.writeContract({address,abi,functionName,args,account:seller,gas:3000000n,chain:null}));
    assert.equal(result.status,"success");return result;
  };
  try{
    const market=await deploy(marketplace),collection=await deploy(edition);
    await send(collection,edition.abi,"mint",[seller,1n,5n]);
    await send(collection,edition.abi,"mint",[seller,2n,3n]);
    await send(collection,edition.abi,"setApprovalForAll",[market,true]);
    const first=await send(market,marketplace.abi,"listEdition",[collection,1n,4n,parseEther("0.1")]);
    const second=await send(market,marketplace.abi,"listEdition",[collection,2n,2n,parseEther("0.2")]);
    assert.notEqual(first.transactionHash,second.transactionHash);
    assert.deepEqual(await client.readContract({address:market,abi:marketplace.abi,functionName:"getEditionListing",args:[collection,1n,seller]}),{quantity:4n,unitPrice:parseEther("0.1")});
    assert.deepEqual(await client.readContract({address:market,abi:marketplace.abi,functionName:"getEditionListing",args:[collection,2n,seller]}),{quantity:2n,unitPrice:parseEther("0.2")});
  }finally{await provider.disconnect();}
});

test("V9 batches approved token listings atomically with a regular Polygon account",async()=>{
  const provider=ganache.provider({logging:{quiet:true},chain:{chainId:137,hardfork:"shanghai"}});
  try {
    const transport=custom(provider);
    const client=createPublicClient({transport,pollingInterval:10});
    const wallet=createWalletClient({transport});
    const [seller,treasury]=await wallet.getAddresses();
    const v9=output.contracts["NFTMarketplaceV9.sol"].HOJNFTMarketplaceV9;
    const receipt=hash=>client.waitForTransactionReceipt({hash,pollingInterval:10});
    const deploy=async(artifact,args=[])=>{
      const r=await receipt(await wallet.deployContract({account:seller,chain:null,abi:artifact.abi,bytecode:"0x"+artifact.evm.bytecode.object,args,gas:10000000n}));
      assert.equal(r.status,"success");
      return r.contractAddress;
    };
    const market=await deploy(v9,[treasury]),collection=await deploy(nft),payment=await deploy(nft);
    const write=async(address,abi,functionName,args,account=seller)=>receipt(await wallet.writeContract({address,abi,functionName,args,account,chain:null,gas:3000000n}));
    const batch=(ids,prices)=>write(market,v9.abi,"batchListTokenItems",[collection,ids,payment,prices]);
    const listing=id=>client.readContract({address:market,abi:v9.abi,functionName:"getTokenListing",args:[collection,id]});
    for(const id of [1n,2n])await write(collection,nft.abi,"mint",[seller,id]);
    assert.equal((await batch([1n,2n],[10n,20n])).status,"reverted");
    await write(market,v9.abi,"setAllowedPaymentToken",[payment,true],treasury);
    assert.equal((await batch([1n,2n],[10n,20n])).status,"reverted");
    await write(collection,nft.abi,"setApprovalForAll",[market,true]);
    for(const [ids,prices] of [[[],[]],[[1n],[10n,20n]],[[1n,2n],[10n,0n]],[[1n,3n],[10n,20n]]]){
      assert.equal((await batch(ids,prices)).status,"reverted");
      assert.equal((await listing(1n)).price,0n);
    }
    const result=await batch([1n,2n],[10n,20n]);
    assert.equal(result.status,"success");
    assert.equal(result.logs.length,2);
    for(const log of result.logs)assert.equal(decodeEventLog({abi:v9.abi,...log}).eventName,"TokenItemListed");
    for(const id of [1n,2n])assert.deepEqual(await listing(id),{seller,paymentToken:getAddress(payment),price:id*10n});
  }finally{await provider.disconnect();}
});

test("V10 enforces native, token and edition deadlines and permits relisting",async()=>{
  const provider=ganache.provider({logging:{quiet:true},chain:{chainId:137,hardfork:"shanghai"}});
  try {
    const transport=custom(provider);
    const client=createPublicClient({transport,pollingInterval:10});
    const wallet=createWalletClient({transport});
    const [seller,treasury]=await wallet.getAddresses();
    const v10=output.contracts["NFTMarketplaceV10.sol"].HOJNFTMarketplaceV10;
    const receipt=hash=>client.waitForTransactionReceipt({hash,pollingInterval:10});
    const deploy=async(artifact,args=[])=>{
      const r=await receipt(await wallet.deployContract({account:seller,chain:null,abi:artifact.abi,bytecode:"0x"+artifact.evm.bytecode.object,args,gas:10000000n}));
      assert.equal(r.status,"success");
      return r.contractAddress;
    };
    const market=await deploy(v10,[treasury]),collection=await deploy(nft),payment=await deploy(nft);
    const write=async(address,abi,functionName,args,account=seller,value=0n)=>receipt(await wallet.writeContract({address,abi,functionName,args,account,value,chain:null,gas:3000000n}));
    const zero="0x"+"0".repeat(40);
    const editions=await deploy(edition);
    const read=(functionName,args)=>client.readContract({address:market,abi:v10.abi,functionName,args});
    const end=(await client.getBlock()).timestamp+600n;
    for(const id of [1n,2n,3n])await write(collection,nft.abi,"mint",[seller,id]);
    await write(editions,edition.abi,"mint",[seller,4n,3n]);
    for(const asset of [collection,editions])await write(asset,nft.abi,"setApprovalForAll",[market,true]);
    await write(market,v10.abi,"setAllowedPaymentToken",[payment,true],treasury);
    const timed=(ids,asset,expiry)=>write(market,v10.abi,"listTimed",[collection,ids,asset,ids.map(()=>100n),expiry]);
    assert.equal((await timed([1n],zero,1n)).status,"reverted");
    assert.equal((await timed([1n,2n],zero,end)).status,"success");
    assert.equal((await timed([3n],payment,end)).status,"success");
    assert.equal((await write(market,v10.abi,"listTimedEdition",[editions,4n,2n,100n,end])).status,"success");
    assert.equal(await read("listingExpiry",[collection,1n,0,seller]),end);
    assert.equal((await read("getTokenListing",[collection,3n])).price,100n);
    assert.equal((await read("getEditionListing",[editions,4n,seller])).quantity,2n);
    await provider.request({method:"evm_mine",params:[Number(end)]});
    assert.equal((await read("getListing",[collection,1n])).price,0n);
    assert.equal((await read("getTokenListing",[collection,3n])).price,0n);
    assert.equal((await read("getEditionListing",[editions,4n,seller])).quantity,0n);
    for(const [name,args,value] of [
      ["buyItem",[collection,1n],100n],
      ["batchBuy",[[collection,collection],[1n,2n]],200n],
      ["buyTokenItem",[collection,3n,payment,100n],0n],
      ["buyEdition",[editions,4n,seller,1n,100n],100n],
    ])assert.equal((await write(market,v10.abi,name,args,treasury,value)).status,"reverted",name);
    assert.equal((await write(market,v10.abi,"listItem",[collection,1n,100n])).status,"success");
    assert.equal(await read("listingExpiry",[collection,1n,0,seller]),0n);
    assert.equal((await write(market,v10.abi,"buyItem",[collection,1n],treasury,100n)).status,"success");
  } finally {await provider.disconnect();}
});
