import type { MarketplaceChainId } from "./marketplace-chains";
import { createPublicClient, decodeAbiParameters, http, keccak256, pad, parseAbi, stringToHex, type Address, type Hex } from "viem";

const topic = (signature:string) => keccak256(stringToHex(signature));
const transfer = topic("Transfer(address,address,uint256)");
const single = topic("TransferSingle(address,address,address,uint256,uint256)");
const batch = topic("TransferBatch(address,address,address,uint256[],uint256[])");
const abi = parseAbi([
  "function ownerOf(uint256 id) view returns (address)",
  "function balanceOf(address owner, uint256 id) view returns (uint256)",
]);
type Candidate = { contractAddress:Address; tokenId:string; tokenType:"ERC-721"|"ERC-1155" };
type Log = { address:Address; topics:Hex[]; data:Hex; removed?:boolean };

// Keep each request bounded on networks with small log windows. A cursor
// continues backwards from the exact preceding block, even as the tip moves.
export async function rpcHoldings(owner:Address, rpcUrl:string, chainId:MarketplaceChainId, pageEnd?: bigint | null, scanBlocks?:number) {
  const client=createPublicClient({transport:http(rpcUrl,{retryCount:0,timeout:8000,batch:chainId===109?{batchSize:20}:false})});
  const logClient=createPublicClient({transport:http(rpcUrl,{retryCount:0,timeout:chainId===109?18000:6000})});
  const tip=await client.getBlockNumber();
  const latest=pageEnd==null || pageEnd>tip ? tip : pageEnd;
  const windows:Partial<Record<MarketplaceChainId,bigint>>={
    1:5000n,25:2000n,109:1_000_000n,
    5042:1000n,4663:30000n,
  };
  const window=rpcUrl.includes(".drpc.org") ? 100n :
    ([56,137,8453].includes(chainId) ? 10000n : windows[chainId]??50_000n);
  const pageSize=window*(pageEnd!==undefined ? 2n : 5n);
  const requested=scanBlocks && Number.isSafeInteger(scanBlocks) && scanBlocks>0 ? BigInt(scanBlocks) : pageSize;
  const span=requested<pageSize ? requested : pageSize;
  const first=latest>=span ? latest-span+1n : 0n;
  const recipient=pad(owner.toLowerCase() as Hex);
  const candidates=new Map<string,Candidate>();
  let incomplete=false;
  const ranges:Array<()=>Promise<void>>=[];
  async function scan(from:bigint,to:bigint,edition:boolean) {
    const logs:Log[]=await logClient.request({method:"eth_getLogs",params:[{
      fromBlock:('0x'+from.toString(16)) as Hex,toBlock:('0x'+to.toString(16)) as Hex,
      topics:edition?[[single,batch],null,null,recipient]:[transfer,null,recipient,null],
    }]});
    for(const log of logs){
      if(log.removed || log.topics.length!==4)continue;
      if(log.topics[edition?3:2].toLowerCase()!==recipient)continue;
      try {
        const ids=!edition?[BigInt(log.topics[3])]:log.topics[0]===single
          ? [decodeAbiParameters([{type:"uint256"},{type:"uint256"}],log.data)[0]]
          : decodeAbiParameters([{type:"uint256[]"},{type:"uint256[]"}],log.data)[0];
        for(const id of ids){
          const tokenType=edition?"ERC-1155":"ERC-721";
          candidates.set([log.address.toLowerCase(),tokenType,id].join(":"),{
            contractAddress:log.address,tokenId:String(id),tokenType,
          });
        }
      }catch{incomplete=true;}
    }
  }
  for(let to=latest;to>=first;to-=window){
    const from=to-first>=window?to-window+1n:first;
    for(const edition of [false,true]){
      const end=to;
      ranges.push(()=>scan(from,end,edition));
    }
  }
  await Promise.all(Array.from({length:4},async()=>{
    for(let run=ranges.shift();run;run=ranges.shift()){
      try{await run();}catch{incomplete=true;}
    }
  }));
  const owned:Array<Candidate & {quantity:string}>=[];
  const items=[...candidates.values()];
  const batchSize=chainId===109?20:5;
  for(let i=0;i<items.length;i+=batchSize){
    await Promise.all(items.slice(i,i+batchSize).map(async item=>{
      const address=item.contractAddress,id=BigInt(item.tokenId);
      try{
        const quantity=item.tokenType==="ERC-1155"
          ? await client.readContract({address,abi,functionName:"balanceOf",args:[owner,id]})
          : (await client.readContract({address,abi,functionName:"ownerOf",args:[id]})).toLowerCase()===owner.toLowerCase()?1n:0n;
        if(quantity>0n)owned.push({...item,quantity:String(quantity)});
      }catch{incomplete=true;}
    }));
  }
  return {owned,incomplete,nextBlock:first>0n?String(first-1n):null};
}

// The magazine contract supports ERC-721 enumeration, so covers can be
// displayed without waiting for explorer indexing or a transfer scan.
const enumerable = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
]);
export async function magazinePage(owner:Address,rpcUrl:string,address:Address,offset:number){
  const client=createPublicClient({transport:http(rpcUrl,{retryCount:1,timeout:6000,batch:{batchSize:25}})});
  const blockNumber=await client.getBlockNumber();
  const read={address,abi:enumerable,blockNumber};
  const balance=await client.readContract({...read,functionName:"balanceOf",args:[owner]});
  const count=Math.max(0,Math.min(100,Number(balance)-offset));
  const results=await Promise.allSettled(Array.from({length:count},(_,i)=>
    client.readContract({...read,functionName:"tokenOfOwnerByIndex",args:[owner,BigInt(offset+i)]})
  ));
  return {
    ids:results.flatMap(r=>r.status==="fulfilled"?[String(r.value)]:[]),
    nextOffset:BigInt(offset+count)<balance?offset+count:null,
    incomplete:results.some(r=>r.status==="rejected"),
  };
}
