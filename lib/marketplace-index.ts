import { rememberPrices } from "./saved-prices";
import { BaseError, ContractFunctionRevertedError, createPublicClient, decodeEventLog, erc721Abi, erc1155Abi, fallback, http, type Address, type Hex } from "viem";
import { polygonWeth, marketplaceAbi, type IndexedOffer } from "./marketplace-abi";
import type { MarketplaceChainId } from "./marketplace-chains";
import { polygon } from "viem/chains";
import { POLYGON_ARCHIVE_RPC, type chainConfig } from "./server-marketplace-config";

export type D1PreparedStatement = {
  bind: (...values: unknown[]) => D1PreparedStatement;
  first: <T = Record<string, unknown>>() => Promise<T | null>;
};
export type D1Database = {
  prepare: (query: string) => D1PreparedStatement;
  batch: (statements: D1PreparedStatement[]) => Promise<Array<{ results: Record<string, unknown>[] }>>;
};
export type RpcLog = { data: Hex; topics: [] | [Hex, ...Hex[]]; blockNumber: Hex; transactionHash: Hex; logIndex: Hex; timestamp?:number };
export type Listing = {
  id: string; chainId: number; nftAddress: Address; tokenId: string; seller: Address;
  price: string; transactionHash: Hex; createdBlock: number; updatedBlock: number;
  tokenType?: "ERC-721" | "ERC-1155"; quantity?: string; listedAt?: number; currency?: "WETH";
};
export type Activity = {
  id: string; chainId: number; eventType: string; nftAddress: Address | null; tokenId: string | null;
  seller: Address | null; buyer: Address | null; price: string | null; marketplaceFee: string | null;
  royaltyRecipient: Address | null; royaltyAmount: string | null; transactionHash: Hex;
  blockNumber: number; logIndex: number; timestamp: number; expiresAt?: number;
  currency?: "WETH"; tokenType?: "ERC-1155"; quantity?: string; unitPrice?: string; remaining?: string;
};
export const itemId = (chainId: number, nft: string, token: string) => `${chainId}:${nft.toLowerCase()}:${token}`;
export const offerId = (chainId: number, nft: string, token: string, buyer: string) => `${itemId(chainId,nft,token)}:${buyer.toLowerCase()}`;
export const editionOfferId = (chainId: number, nft: string, token: string, buyer: string) => `${offerId(chainId,nft,token,buyer)}:edition`;

// Shared by stateless replay and persistent indexing so both paths settle offers identically.
export function decodeMarketplaceLogs(chainId: number, logs: RpcLog[]): Activity[] {
  const events: Activity[] = [];
  for (const log of logs) {
    let decoded;
    try { decoded = decodeEventLog({abi: marketplaceAbi, data: log.data, topics: log.topics, strict: true}); }
    catch { continue; } // Unknown future events do not prevent indexing known events.
    const base: Activity = {
      id: `${chainId}:${log.transactionHash}:${Number(BigInt(log.logIndex))}`, chainId,
      eventType: "", nftAddress: null, tokenId: null, seller: null, buyer: null, price: null,
      marketplaceFee: null, royaltyRecipient: null, royaltyAmount: null,
      transactionHash: log.transactionHash, blockNumber: Number(BigInt(log.blockNumber)),
      logIndex: Number(BigInt(log.logIndex)), timestamp: log.timestamp??0,
    };
    switch (decoded.eventName) {
      case "TokenItemListed":
      case "TokenItemCanceled":
      case "TokenItemBought": {
        const a=decoded.args;
        if(chainId!==137 || a.paymentToken.toLowerCase()!==polygonWeth.toLowerCase()) break;
        events.push({...base,currency:"WETH",nftAddress:a.nftAddress,tokenId:String(a.tokenId),seller:a.seller,
          eventType:decoded.eventName==="TokenItemListed"?"listed":decoded.eventName==="TokenItemBought"?"sold":"canceled",
          price:"price" in a?String(a.price):null});
        break;
      }
      case "EditionOfferMade": {
        const a=decoded.args;events.push({...base,eventType:"offer",tokenType:"ERC-1155",nftAddress:a.nftAddress,tokenId:String(a.tokenId),buyer:a.buyer,price:String(a.amount),quantity:String(a.quantity),expiresAt:Number(a.expiresAt)});break;
      }
      case "EditionOfferCanceled": {
        const a=decoded.args;events.push({...base,eventType:"offer_canceled",tokenType:"ERC-1155",nftAddress:a.nftAddress,tokenId:String(a.tokenId),buyer:a.buyer,price:String(a.amount),quantity:String(a.quantity)});break;
      }
      case "EditionOfferAccepted": {
        const a=decoded.args;events.push({...base,eventType:"offer_accepted",tokenType:"ERC-1155",nftAddress:a.nftAddress,tokenId:String(a.tokenId),seller:a.seller,buyer:a.buyer,price:String(a.amount),quantity:String(a.quantity),marketplaceFee:String(a.marketplaceFee),royaltyRecipient:a.royaltyRecipient,royaltyAmount:String(a.royaltyAmount)});break;
      }
      case "EditionListed": {
        const a=decoded.args;events.push({...base,eventType:"listed",tokenType:"ERC-1155",nftAddress:a.nftAddress,tokenId:String(a.tokenId),seller:a.seller,price:String(a.unitPrice),unitPrice:String(a.unitPrice),quantity:String(a.quantity)});break;
      }
      case "EditionCanceled": {
        const a=decoded.args;events.push({...base,eventType:"canceled",tokenType:"ERC-1155",nftAddress:a.nftAddress,tokenId:String(a.tokenId),seller:a.seller});break;
      }
      case "EditionBought": {
        const a=decoded.args;events.push({...base,eventType:"sold",tokenType:"ERC-1155",nftAddress:a.nftAddress,tokenId:String(a.tokenId),seller:a.seller,buyer:a.buyer,quantity:String(a.quantity),unitPrice:String(a.unitPrice),remaining:String(a.remaining),price:String(a.unitPrice*a.quantity),marketplaceFee:String(a.marketplaceFee),royaltyRecipient:a.royaltyRecipient,royaltyAmount:String(a.royaltyAmount)});break;
      }
      case "ItemListed": {
        const a=decoded.args; events.push({...base,eventType:"listed",nftAddress:a.nftAddress,tokenId:String(a.tokenId),seller:a.seller,price:String(a.price)}); break;
      }
      case "ItemCanceled": {
        const a=decoded.args; events.push({...base,eventType:"canceled",nftAddress:a.nftAddress,tokenId:String(a.tokenId),seller:a.seller}); break;
      }
      case "ItemBought": {
        const a=decoded.args; events.push({...base,eventType:"sold",nftAddress:a.nftAddress,tokenId:String(a.tokenId),buyer:a.buyer,price:String(a.price),marketplaceFee:String(a.marketplaceFee),royaltyRecipient:a.royaltyRecipient,royaltyAmount:String(a.royaltyAmount)}); break;
      }
      case "OfferAccepted": {
        const a=decoded.args; events.push({...base,eventType:"offer_accepted",nftAddress:a.nftAddress,tokenId:String(a.tokenId),seller:a.seller,buyer:a.buyer,price:String(a.amount),marketplaceFee:String(a.marketplaceFee),royaltyRecipient:a.royaltyRecipient,royaltyAmount:String(a.royaltyAmount)}); break;
      }
      case "OfferMade": {
        const a=decoded.args; events.push({...base,eventType:"offer",nftAddress:a.nftAddress,tokenId:String(a.tokenId),buyer:a.buyer,price:String(a.amount),expiresAt:Number(a.expiresAt)}); break;
      }
      case "OfferCanceled": {
        const a=decoded.args; events.push({...base,eventType:"offer_canceled",nftAddress:a.nftAddress,tokenId:String(a.tokenId),buyer:a.buyer,price:String(a.amount)}); break;
      }
      case "ProceedsWithdrawn": events.push({...base,eventType:"withdrawn",seller:decoded.args.seller,price:String(decoded.args.amount)}); break;
    }
  }
  return events.sort((a,b)=>a.blockNumber-b.blockNumber||a.logIndex-b.logIndex);
}

export function replayEvents(events: Activity[]) {
  const listings = new Map<string, Listing>();
  const offers = new Map<string, IndexedOffer>();
  for (const event of events) {
    const { chainId, nftAddress, tokenId, seller, buyer, price, transactionHash, blockNumber } = event;
    if (!nftAddress || tokenId === null) continue;
    const id=itemId(chainId,nftAddress,tokenId)+(event.currency ? ":weth":"");
    if(event.tokenType==="ERC-1155"&&buyer&&["offer","offer_canceled","offer_accepted"].includes(event.eventType)){
      const key=editionOfferId(chainId,nftAddress,tokenId,buyer);
      if(event.eventType==="offer"&&price&&event.quantity)offers.set(key,{id:key,chainId,nftAddress,tokenId,buyer,amount:price,quantity:event.quantity,tokenType:"ERC-1155",expiresAt:event.expiresAt!,status:"active",transactionHash,blockNumber});
      else offers.delete(key);
      continue;
    }
    if(event.tokenType==="ERC-1155"&&seller){
      const editionId=`${id}:${seller.toLowerCase()}`;
      const quantity=event.eventType==="listed"?event.quantity:event.remaining;
      if(event.eventType==="canceled"||quantity==="0")listings.delete(editionId);
      else if(quantity&&event.unitPrice)listings.set(editionId,{id:editionId,chainId,nftAddress,tokenId,seller,price:event.unitPrice,quantity,tokenType:"ERC-1155",transactionHash,createdBlock:blockNumber,updatedBlock:blockNumber,listedAt:event.eventType==="listed"?event.timestamp:listings.get(editionId)?.listedAt});
      continue;
    }
    if (event.eventType === "listed" && seller && price) listings.set(id,{...(event.currency?{currency:event.currency}:{}),id,chainId,nftAddress,tokenId,seller,price,transactionHash,createdBlock:blockNumber,updatedBlock:blockNumber,listedAt:event.timestamp});
    if (["sold","canceled","offer_accepted"].includes(event.eventType)) {
      if (!event.seller) event.seller=listings.get(id)?.seller??null;
      listings.delete(id);
    }
    if (buyer && event.eventType === "offer" && price) {
      const key=offerId(chainId,nftAddress,tokenId,buyer);
      offers.set(key,{id:key,chainId,nftAddress,tokenId,buyer,amount:price,expiresAt:event.expiresAt!,status:"active",transactionHash,blockNumber});
    }
    if (buyer && ["offer_canceled","offer_accepted"].includes(event.eventType)) offers.delete(offerId(chainId,nftAddress,tokenId,buyer));
  }
  return {listings:[...listings.values()],offers:[...offers.values()],activity:events};
}

export async function mapLimit<T,U>(items:T[],limit:number,fn:(item:T)=>Promise<U>):Promise<U[]> {
  const results:U[]=new Array(items.length); let next=0;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(next<items.length){const i=next++;results[i]=await fn(items[i]);}
  }));
  return results;
}

export function summarizeCollections(chainId: number, listings: Listing[]) {
  const groups=new Map<string,{chainId:number;nftAddress:string;floorPrice:string;listingCount:number;latestBlock:number;sampleTokenId:string}>();
  for(const item of listings){
    const key=item.nftAddress.toLowerCase(); const group=groups.get(key);
    if(!group){groups.set(key,{chainId,nftAddress:item.nftAddress,floorPrice:item.price,listingCount:1,latestBlock:item.updatedBlock,sampleTokenId:item.tokenId});continue;}
    group.listingCount++;
    if(BigInt(item.price)<BigInt(group.floorPrice))group.floorPrice=item.price;
    if(item.updatedBlock>group.latestBlock){group.latestBlock=item.updatedBlock;group.sampleTokenId=item.tokenId;}
  }
  return [...groups.values()];
}

type Config = ReturnType<typeof chainConfig>;
export function indexClient(config:Config){
  // Cronos's default RPC limits log requests to 2,000 blocks. PublicNode
  // accepts the indexer's 8,000-block ranges, including the older V7 market.
  const rpcUrl=config.chain.id===25&&config.rpcUrl==="https://evm.cronos.org"?"https://cronos-evm-rpc.publicnode.com":config.rpcUrl;
  const polygonTenderly=config.chain.id===137&&rpcUrl===POLYGON_ARCHIVE_RPC;
  const primary=http(rpcUrl,{timeout:12_000,retryCount:1,batch:polygonTenderly});
  // Alchemy's free tier limits eth_getLogs to 10 blocks. It cannot serve this
  // indexer's historical ranges, even though ordinary eth_call reads work.
  const transports=[primary];
  // PublicNode requires a token for older Base logs. Tenderly's public endpoint
  // serves historical ranges up to 1,000 blocks; rangeLogs splits accordingly.
  if(config.chain.id===8453&&rpcUrl==="https://base-rpc.publicnode.com")transports.unshift(http("https://base.gateway.tenderly.co",{timeout:12_000,retryCount:1}));
  if(rpcUrl!==config.rpcUrl&&config.chain.id!==8453)transports.push(http(config.rpcUrl,{timeout:12_000,retryCount:1}));
  // Prefer PublicNode for Base log scans: mainnet.base.org caps ranges at
  // 500 blocks, causing recursive scans to exhaust its public rate limit.
  if(config.chain.id===8453&&rpcUrl!=="https://base-rpc.publicnode.com")transports.push(http("https://base-rpc.publicnode.com",{timeout:12_000,retryCount:1}));
  if(config.chain.id===8453&&rpcUrl!=="https://mainnet.base.org")transports.push(http("https://mainnet.base.org",{timeout:12_000,retryCount:1}));
  // Arcscan's former fallback returns HTTP 530. Keep Arc on its configured
  // provider so rate-limit errors remain visible to the retry logic.
  if(config.fallbackRpcUrl&&config.chain.id!==8453)transports.push(http(config.fallbackRpcUrl,{timeout:12_000,retryCount:1}));
  const transport=transports.length>1?fallback(transports,{shouldThrow:error=>isRangeLimited(error)}):primary;
  return createPublicClient({transport});
}

async function schema(db:D1Database){
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS aura_saved_prices (chain INTEGER NOT NULL, asset TEXT PRIMARY KEY, block INTEGER NOT NULL, data TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS marketplace_verified_snapshots (scope TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL, verified_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS indexer_state (id TEXT PRIMARY KEY NOT NULL, last_block INTEGER NOT NULL, updated_at INTEGER NOT NULL)"),
    // New, address-scoped tables ensure a version upgrade backfills previously skipped offer events.
    db.prepare("CREATE TABLE IF NOT EXISTS marketplace_v3_listings (scope TEXT NOT NULL,id TEXT NOT NULL,chain_id INTEGER NOT NULL,nft_address TEXT NOT NULL,token_id TEXT NOT NULL,seller TEXT NOT NULL,price TEXT NOT NULL,active INTEGER NOT NULL,transaction_hash TEXT NOT NULL,created_block INTEGER NOT NULL,updated_block INTEGER NOT NULL,PRIMARY KEY(scope,id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS marketplace_v3_activity (scope TEXT NOT NULL,id TEXT NOT NULL,chain_id INTEGER NOT NULL,event_type TEXT NOT NULL,nft_address TEXT,token_id TEXT,seller TEXT,buyer TEXT,price TEXT,marketplace_fee TEXT,royalty_recipient TEXT,royalty_amount TEXT,transaction_hash TEXT NOT NULL,block_number INTEGER NOT NULL,log_index INTEGER NOT NULL,timestamp INTEGER NOT NULL,PRIMARY KEY(scope,id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS marketplace_v3_offers (scope TEXT NOT NULL,id TEXT NOT NULL,chain_id INTEGER NOT NULL,nft_address TEXT NOT NULL,token_id TEXT NOT NULL,buyer TEXT NOT NULL,amount TEXT NOT NULL,expires_at INTEGER NOT NULL,status TEXT NOT NULL,transaction_hash TEXT NOT NULL,block_number INTEGER NOT NULL,PRIMARY KEY(scope,id))"),
    db.prepare("CREATE INDEX IF NOT EXISTS marketplace_v3_listing_scope ON marketplace_v3_listings(scope,active,updated_block)"),
    db.prepare("CREATE INDEX IF NOT EXISTS marketplace_v3_activity_scope ON marketplace_v3_activity(scope,block_number,log_index)"),
    db.prepare("CREATE INDEX IF NOT EXISTS marketplace_v3_activity_item ON marketplace_v3_activity(scope,nft_address,token_id,block_number)"),
    db.prepare("CREATE INDEX IF NOT EXISTS marketplace_v3_offer_scope ON marketplace_v3_offers(scope,status)"),
    db.prepare("CREATE TABLE IF NOT EXISTS marketplace_v4_editions (scope TEXT NOT NULL,id TEXT NOT NULL,chain_id INTEGER NOT NULL,nft_address TEXT NOT NULL,token_id TEXT NOT NULL,seller TEXT NOT NULL,price TEXT NOT NULL,quantity TEXT NOT NULL,transaction_hash TEXT NOT NULL,created_block INTEGER NOT NULL,updated_block INTEGER NOT NULL,PRIMARY KEY(scope,id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS marketplace_v5_edition_offers (scope TEXT NOT NULL,id TEXT NOT NULL,chain_id INTEGER NOT NULL,nft_address TEXT NOT NULL,token_id TEXT NOT NULL,buyer TEXT NOT NULL,amount TEXT NOT NULL,quantity TEXT NOT NULL,expires_at INTEGER NOT NULL,status TEXT NOT NULL,transaction_hash TEXT NOT NULL,block_number INTEGER NOT NULL,PRIMARY KEY(scope,id))"),
  ]);
}

export function eventStatements(db:D1Database,scope:string,events:Activity[]){
  const statements:D1PreparedStatement[]=[];
  for(const e of events){
    // Keep token orders separate from native prices, activity, floors and checkout.
    if(e.currency){
      const {currency,...nativeShape}=e;
      statements.push(...eventStatements(db,scope+":"+currency,[nativeShape]));
      continue;
    }
    const id=e.nftAddress&&e.tokenId!==null?itemId(e.chainId,e.nftAddress,e.tokenId):null;
    if(e.tokenType==="ERC-1155"&&e.buyer&&e.nftAddress&&e.tokenId!==null&&["offer","offer_canceled","offer_accepted"].includes(e.eventType)){
      const key=editionOfferId(e.chainId,e.nftAddress,e.tokenId,e.buyer);
      if(e.eventType==="offer")statements.push(db.prepare("INSERT INTO marketplace_v5_edition_offers VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(scope,id) DO UPDATE SET amount=excluded.amount,quantity=excluded.quantity,expires_at=excluded.expires_at,status='active',transaction_hash=excluded.transaction_hash,block_number=excluded.block_number WHERE excluded.block_number>=marketplace_v5_edition_offers.block_number").bind(scope,key,e.chainId,e.nftAddress,e.tokenId,e.buyer,e.price,e.quantity,e.expiresAt,"active",e.transactionHash,e.blockNumber));
      else statements.push(db.prepare("UPDATE marketplace_v5_edition_offers SET status=?,transaction_hash=?,block_number=? WHERE scope=? AND id=? AND block_number<=?").bind(e.eventType==="offer_accepted"?"accepted":"canceled",e.transactionHash,e.blockNumber,scope,key,e.blockNumber));
      statements.push(db.prepare("INSERT OR IGNORE INTO marketplace_v3_activity VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(scope,e.id,e.chainId,e.eventType,e.nftAddress,e.tokenId,e.seller,e.buyer,e.price,e.marketplaceFee,e.royaltyRecipient,e.royaltyAmount,e.transactionHash,e.blockNumber,e.logIndex,e.timestamp));
      continue;
    }
    if(e.tokenType==="ERC-1155"&&e.seller){
      const key=`${id}:${e.seller.toLowerCase()}`,quantity=e.eventType==="listed"?e.quantity:e.remaining;
      if(e.eventType==="canceled"||quantity==="0")statements.push(db.prepare("UPDATE marketplace_v4_editions SET quantity='0',updated_block=? WHERE scope=? AND id=? AND updated_block<=?").bind(e.blockNumber,scope,key,e.blockNumber));
      else if(quantity&&e.unitPrice)statements.push(db.prepare("INSERT INTO marketplace_v4_editions VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(scope,id) DO UPDATE SET price=excluded.price,quantity=excluded.quantity,transaction_hash=excluded.transaction_hash,updated_block=excluded.updated_block WHERE excluded.updated_block>=marketplace_v4_editions.updated_block").bind(scope,key,e.chainId,e.nftAddress,e.tokenId,e.seller,e.unitPrice,quantity,e.transactionHash,e.blockNumber,e.blockNumber));
      statements.push(db.prepare("INSERT OR IGNORE INTO marketplace_v3_activity VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(scope,e.id,e.chainId,e.eventType,e.nftAddress,e.tokenId,e.seller,e.buyer,e.price,e.marketplaceFee,e.royaltyRecipient,e.royaltyAmount,e.transactionHash,e.blockNumber,e.logIndex,e.timestamp));
      continue;
    }
    if(e.eventType==="listed")statements.push(db.prepare("INSERT INTO marketplace_v3_listings VALUES (?,?,?,?,?,?,?,1,?,?,?) ON CONFLICT(scope,id) DO UPDATE SET seller=excluded.seller,price=excluded.price,active=1,transaction_hash=excluded.transaction_hash,updated_block=excluded.updated_block WHERE excluded.updated_block>=marketplace_v3_listings.updated_block").bind(scope,id,e.chainId,e.nftAddress,e.tokenId,e.seller,e.price,e.transactionHash,e.blockNumber,e.blockNumber));
    // Record the previous seller before deactivating a fixed-price listing.
    statements.push(db.prepare("INSERT OR IGNORE INTO marketplace_v3_activity VALUES (?,?,?,?,?,?,COALESCE(?,(SELECT seller FROM marketplace_v3_listings WHERE scope=? AND id=?)),?,?,?,?,?,?,?,?,?)").bind(scope,e.id,e.chainId,e.eventType,e.nftAddress,e.tokenId,e.seller,scope,id,e.buyer,e.price,e.marketplaceFee,e.royaltyRecipient,e.royaltyAmount,e.transactionHash,e.blockNumber,e.logIndex,e.timestamp));
    if(["sold","canceled","offer_accepted"].includes(e.eventType))statements.push(db.prepare("UPDATE marketplace_v3_listings SET active=0,updated_block=?,transaction_hash=? WHERE scope=? AND id=? AND updated_block<=?").bind(e.blockNumber,e.transactionHash,scope,id,e.blockNumber));
    if(e.buyer&&e.nftAddress&&e.tokenId!==null){
      const key=offerId(e.chainId,e.nftAddress,e.tokenId,e.buyer);
      if(e.eventType==="offer")statements.push(db.prepare("INSERT INTO marketplace_v3_offers VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(scope,id) DO UPDATE SET amount=excluded.amount,expires_at=excluded.expires_at,status='active',transaction_hash=excluded.transaction_hash,block_number=excluded.block_number WHERE excluded.block_number>=marketplace_v3_offers.block_number").bind(scope,key,e.chainId,e.nftAddress,e.tokenId,e.buyer,e.price,e.expiresAt,"active",e.transactionHash,e.blockNumber));
      if(["offer_canceled","offer_accepted"].includes(e.eventType))statements.push(db.prepare("UPDATE marketplace_v3_offers SET status=?,transaction_hash=?,block_number=? WHERE scope=? AND id=? AND block_number<=?").bind(e.eventType==="offer_accepted"?"accepted":"canceled",e.transactionHash,e.blockNumber,scope,key,e.blockNumber));
    }
  }
  return statements;
}

const CHUNK_SIZE=8_000, BASE_CHUNK_SIZE=2_000, MAX_CHUNKS=8;
function rpcErrorText(error:unknown):string {
  // Providers may put their range cap in JSON-RPC error.data while the visible
  // message says only "invalid params". Preserve it through viem's wrappers.
  const parts:string[]=[];
  const seen=new Set<unknown>();
  while(error&&typeof error==="object"&&!seen.has(error)){
    seen.add(error);
    parts.push(String(error));
    const nested=error as {data?:unknown;cause?:unknown};
    if(nested.data!==undefined)parts.push(JSON.stringify(nested.data));
    error=nested.cause;
  }
  if(error)parts.push(String(error));
  return parts.join(" ");
}
const isRangeLimited=(error:unknown)=>/range|too many.*(?:logs|results)|response size|limit.*block|maximum.*block|query.*exceed/i.test(rpcErrorText(error))&&!isRateLimited(error);
const isRateLimited=(error:unknown)=>/429|rate limit|request limit reached|too many requests|compute units/i.test(rpcErrorText(error));
const isContractRevert=(error:unknown)=>error instanceof BaseError&&error.walk(cause=>cause instanceof ContractFunctionRevertedError) instanceof ContractFunctionRevertedError;
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
async function withRateLimitRetry<T>(read:()=>Promise<T>):Promise<T>{
  for(let attempt=0;;attempt++){
    try{return await read();}
    catch(error){
      if(!isRateLimited(error)||attempt===4)throw error;
      await wait(2_000*2**attempt);
    }
  }
}
async function withVerificationRetry<T>(read:()=>Promise<T>):Promise<T>{
  for(let attempt=0;;attempt++){
    try{return await read();}
    catch(error){
      if(attempt===2||isContractRevert(error))throw error;
      await wait(350*2**attempt);
    }
  }
}
export async function rangeLogs(client:ReturnType<typeof indexClient>,address:Address,start:number,end:number,onRange?:(logs:RpcLog[],through:number)=>Promise<void>):Promise<{logs:RpcLog[];through:number}> {
  if(start>end)return {logs:[],through:end};
  try {
    const logs=await withRateLimitRetry(()=>client.request({method:"eth_getLogs",params:[{address,fromBlock:`0x${start.toString(16)}`,toBlock:`0x${end.toString(16)}`}]}) as Promise<RpcLog[]>);
    await onRange?.(logs,end);
    return {logs,through:end};
  } catch(error) {
    // Retry only range/result-size errors, never turn authentication or throttling
    // failures into hundreds of additional requests. No cursor advances on error.
    if(end===start||!isRangeLimited(error))throw error;
    const detail=rpcErrorText(error);
    const maximum=Number((detail.match(/maximum\s+(\d[\d,]*)\s+blocks/i)?.[1]
      ??detail.match(/maximum\s+block\s+range\s*:\s*(\d[\d,]*)/i)?.[1])?.replaceAll(",",""));
    if(maximum>0&&maximum<end-start+1){
      const logs:RpcLog[]=[];
      // Fetch a bounded batch concurrently, then checkpoint in block order.
      // A failed range must never advance the cursor past missing history.
      for(let from=start;from<=end;from+=maximum*4){
        const ranges=Array.from({length:Math.min(4,Math.ceil((end-from+1)/maximum))},(_,index)=>from+index*maximum);
        const results=await Promise.allSettled(ranges.map(first=>rangeLogs(client,address,first,Math.min(first+maximum-1,end))));
        for(const result of results){
          if(result.status==="rejected")throw result.reason;
          await onRange?.(result.value.logs,result.value.through);
          logs.push(...result.value.logs);
        }
      }
      return {logs,through:end};
    }
    const middle=Math.floor((start+end)/2);
    // Some RPCs cap eth_getLogs to fewer blocks than CHUNK_SIZE. Read both
    // halves so a stateless request does not repeatedly stop at the first cap.
    const first=await rangeLogs(client,address,start,middle,onRange);
    const second=await rangeLogs(client,address,middle+1,end,onRange);
    return {logs:[...first.logs,...second.logs],through:end};
  }
}
type VerifiedIndex=Awaited<ReturnType<typeof buildIndex>>&{verifiedAt?:number};
const pending=new Map<string,Promise<VerifiedIndex>>();
const verifiedSnapshots=new Map<string,{data:string;verifiedAt:number}>();
async function buildWithSnapshot(config:Config,scope:string,db?:D1Database):Promise<VerifiedIndex>{
  if(db)await schema(db);
  async function previous(){
    const row=db?await db.prepare("SELECT data,verified_at AS verifiedAt FROM marketplace_verified_snapshots WHERE scope=?").bind(scope).first<{data:string;verifiedAt:number}>():verifiedSnapshots.get(scope);
    if(!row)return null;
    const saved=JSON.parse(row.data) as Awaited<ReturnType<typeof buildIndex>>;
    return {...saved,verifiedAt:row.verifiedAt,stale:true,offers:[],sync:{...saved.sync,caughtUp:false},syncError:`Live verification is unavailable. Showing read-only listings last verified at ${new Date(row.verifiedAt).toISOString()}. Retry to refresh.`};
  }
  try{
    const result=await buildIndex(config,scope,db);
    if(db)await rememberPrices(db,[...result.listings,...(result.tokenListings??[])]).catch(()=>console.warn("Could not save listing prices"));
    if(result.verificationFailed){
      if(result.listings.length===0){const saved=await previous();if(saved)return saved;}
      return result;
    }
    const data=JSON.stringify(result),verifiedAt=Date.now();
    if(db)await db.batch([db.prepare("INSERT INTO marketplace_verified_snapshots VALUES (?,?,?) ON CONFLICT(scope) DO UPDATE SET data=excluded.data,verified_at=excluded.verified_at WHERE excluded.verified_at>=marketplace_verified_snapshots.verified_at").bind(scope,data,verifiedAt)]);
    else verifiedSnapshots.set(scope,{data,verifiedAt});
    return {...result,verifiedAt};
  }catch(error){const saved=await previous();if(saved)return saved;throw error;}
}
export async function explorerLogs(baseUrl:string,address:string,start:number,end:number,apiKey?:string){
  async function read(url:URL){
    if(apiKey)url.searchParams.set("apikey",apiKey);
    const response=await fetch(url,{signal:AbortSignal.timeout(12_000)});
    if(!response.ok)throw new Error("Explorer log history unavailable");
    return response.json() as Promise<{items?:Array<{height?:number;block_number:number;index:number;topics:Array<Hex|null>;transaction_hash:Hex;data:Hex;block_timestamp:string}>;next_page_params?:Record<string,string|number>|null}>;
  }
  const head=await read(new URL(`${baseUrl}/blocks?type=block`));
  const height=head.items?.[0]?.height;
  if(height===undefined||!Number.isSafeInteger(height))throw new Error("Explorer height unavailable");
  const through=Math.min(end,height),logs:RpcLog[]=[],seen=new Set<string>();
  let cursor:Record<string,string|number>|null=null;
  do{
    const url=new URL(`${baseUrl}/addresses/${address}/logs`);
    for(const [key,value] of Object.entries(cursor??{}))url.searchParams.set(key,String(value));
    const page=await read(url);
    if(!Array.isArray(page.items))throw new Error("Explorer log history malformed");
    for(const item of page.items){
      if(!Number.isSafeInteger(item.block_number)||!Number.isSafeInteger(item.index)||!Array.isArray(item.topics)||!item.transaction_hash||!item.data)throw new Error("Explorer log malformed");
      if(item.block_number<start||item.block_number>through)continue;
      logs.push({data:item.data,topics:item.topics.filter(Boolean) as RpcLog["topics"],blockNumber:`0x${item.block_number.toString(16)}`,logIndex:`0x${item.index.toString(16)}`,transactionHash:item.transaction_hash,timestamp:Math.floor(Date.parse(item.block_timestamp)/1000)||0});
    }
    cursor=page.next_page_params??null;
    if(cursor){const key=JSON.stringify(cursor);if(seen.has(key))throw new Error("Explorer pagination did not advance");seen.add(key);}
  }while(cursor);
  return {logs,through};
}
const statelessSnapshots=new Map<string,{fromBlock:number;through:number;events:Activity[]}>();
const recentIndexes = new Map<string, { index: VerifiedIndex; expiresAt: number }>();

export async function loadMarketplaceIndex(config: Config, db?: D1Database, reuseRecent = false) {
  const scope = `marketplace:v3:${config.chain.id}:${config.address.toLowerCase()}`;
  const pendingScope = `${scope}:${db ? "durable" : "stateless"}:${config.deployBlock}`;
  // Group concurrent requests and reuse a recent confirmed result for read-only views.
  const cached = recentIndexes.get(pendingScope);
  if (reuseRecent && cached && cached.expiresAt > Date.now()) return cached.index;
  const inFlight = pending.get(pendingScope);
  if (inFlight) return inFlight;

  const work = buildWithSnapshot(config, scope, db);
  pending.set(pendingScope, work);
  try {
    const index = await work;
    if (!index.stale && (!index.syncError || index.listings.length > 0)) {
      if (recentIndexes.size >= 32) {
        const oldest = recentIndexes.keys().next().value;
        if (oldest) recentIndexes.delete(oldest);
      }
      recentIndexes.set(pendingScope, { index, expiresAt: Date.now() + (index.sync.caughtUp && !index.syncError ? 15_000 : 5_000) });
    }
    return index;
  } finally {
    if (pending.get(pendingScope) === work) pending.delete(pendingScope);
  }
}

async function buildIndex(config:Config,scope:string,db?:D1Database){
  const client=indexClient(config), address=config.address as Address, chainId=config.chain.id as MarketplaceChainId;
  // Public RPCs can stall or fail eth_call during listing verification.
  // Alchemy can serve these small reads even though its free tier cannot scan
  // the broad log ranges used by the indexer above.
  const verificationClient=chainId===137
    ? createPublicClient({
        chain: polygon,
        batch: { multicall: true },
        transport: fallback([...new Set([
          config.fallbackRpcUrl,
          config.rpcUrl === POLYGON_ARCHIVE_RPC ? config.chain.rpcUrl : config.rpcUrl,
          POLYGON_ARCHIVE_RPC,
        ])].filter((url):url is string=>!!url).map(url=>http(url,{timeout:8_000,retryCount:0})),{shouldThrow:()=>false}),
      })
    : chainId===8453&&config.fallbackRpcUrl
    ? createPublicClient({transport:fallback([
        http(config.fallbackRpcUrl,{timeout:8_000,retryCount:1}),
        http(config.rpcUrl,{timeout:8_000,retryCount:1}),
        http("https://mainnet.base.org",{timeout:8_000,retryCount:1}),
      ],{shouldThrow:()=>false})})
    : client;
  const chunkSize=chainId===8453?BASE_CHUNK_SIZE:CHUNK_SIZE;
  const rpcConcurrency=chainId===137&&config.rpcUrl===POLYGON_ARCHIVE_RPC?8:(chainId===8453||chainId===137)&&config.fallbackRpcUrl?4:chainId===8453||chainId===5042?1:chainId===137?2:6;
  // A durable index keeps a confirmation buffer before committing events. The
  // stateless path replays its window on every read, so it can show mined
  // listings and sales immediately and self-correct after a reorg.
  const safeLatest=Math.max(0,Number(await withRateLimitRetry(()=>client.getBlockNumber()))-(db?config.chain.confirmations:0));
  const deployBlock=Number(config.deployBlock);
  const cursorScope=chainId===137?scope+":with-weth":scope;
  // Always begin at deployment: a recent-block window loses older NFTs that
  // remain listed. Warm snapshots resume historical scans without discarding them.
  let start=deployBlock;
  if(db){await schema(db);const state=await db.prepare("SELECT last_block AS lastBlock FROM indexer_state WHERE id=?").bind(cursorScope).first<{lastBlock:number}>();start=Math.max(deployBlock,(state?.lastBlock??deployBlock-1)+1);}
  const fromBlock=start, events:Activity[]=[];
  if(!db){
    const snapshot=statelessSnapshots.get(scope);
    if(snapshot&&snapshot.fromBlock<=fromBlock&&snapshot.through<=safeLatest){
      // Re-read the recent confirmation window so a chain reorganization can
      // replace events kept by this warm serverless instance.
      start=Math.max(fromBlock,snapshot.through-config.chain.confirmations+1);
      events.push(...snapshot.events.filter(event=>event.blockNumber>=fromBlock&&event.blockNumber<start));
    }
  }
  let chunks=0,logsProcessed=0;
  let scanError:string|null=null;
  if(db&&[1,109,137,8453].includes(chainId)&&start<=safeLatest){
    try{
      const result=await explorerLogs(config.chain.explorerApiUrl,address,start,safeLatest);
      const decoded=decodeMarketplaceLogs(chainId,result.logs);
      if(result.through>=start){
        const statements=eventStatements(db,scope,decoded);
        statements.push(db.prepare("INSERT INTO indexer_state VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET last_block=MAX(last_block,excluded.last_block),updated_at=excluded.updated_at").bind(cursorScope,result.through,Date.now()));
        await db.batch(statements);
        logsProcessed+=result.logs.length;
        start=result.through+1;
      }
      if(result.through<safeLatest)scanError=`Explorer history is ${safeLatest-result.through} blocks behind the network; newer activity is still syncing.`;
    }catch{/* Resume the bounded RPC scan from the last committed cursor. */}
  }
  if(!db){
    try{
      // Try a full historical range first. Providers with range caps are split
      // by rangeLogs; providers accepting broad ranges avoid hundreds of reads.
      const recordRange=async(logs:RpcLog[],through:number)=>{
        const decoded=decodeMarketplaceLogs(chainId,logs);
        const times=new Map<number,number>();
        await mapLimit([...new Set(decoded.filter(e=>!e.timestamp).map(e=>e.blockNumber))],rpcConcurrency,async block=>{times.set(block,Number((await withRateLimitRetry(()=>client.getBlock({blockNumber:BigInt(block)}))).timestamp));});
        decoded.forEach(e=>{e.timestamp=e.timestamp||times.get(e.blockNumber)!;});
        events.push(...decoded);
        logsProcessed+=logs.length;
        start=through+1;
        statelessSnapshots.set(scope,{fromBlock,through,events:[...events]});
        // Space Arc's capped reads rather than exhausting the public provider.
        if(chainId===5042&&through<safeLatest)await wait(1_000);
      };
      if([1,109,8453].includes(chainId)||chainId===137&&config.rpcUrl!==POLYGON_ARCHIVE_RPC||chainId===5042&&config.chain.explorerApiKey){
        // Paginated explorer history avoids archive restrictions and thousands
        // of tiny RPC log requests. Every resulting listing is still checked onchain.
        try{
          const result=await explorerLogs(config.chain.explorerApiUrl,address,start,safeLatest,chainId===5042?config.chain.explorerApiKey:undefined);
          await recordRange(result.logs,result.through);
          if(result.through<safeLatest)scanError=`Explorer history is ${safeLatest-result.through} blocks behind the network. Listings are complete through block ${result.through}; newer activity is still syncing.`;
        }catch{await rangeLogs(client,address,start,safeLatest,recordRange);}
      }else await rangeLogs(client,address,start,safeLatest,recordRange);
    }catch(error){
      // Never turn a provider outage into an empty successful marketplace.
      if(!events.length)throw error;
      scanError="Historical indexing was interrupted. Previously indexed listings are being checked; retry to finish syncing.";
    }
  }else while(start<=safeLatest&&!scanError&&chunks++<MAX_CHUNKS){
    const {logs,through:end}=await rangeLogs(client,address,start,Math.min(start+chunkSize-1,safeLatest));
    const decoded=decodeMarketplaceLogs(chainId,logs as RpcLog[]);
    const times=new Map<number,number>();
    await mapLimit([...new Set(decoded.map(e=>e.blockNumber))],rpcConcurrency,async block=>{times.set(block,Number((await withRateLimitRetry(()=>client.getBlock({blockNumber:BigInt(block)}))).timestamp));});
    decoded.forEach(e=>{e.timestamp=times.get(e.blockNumber)!;});
    const statements=eventStatements(db,scope,decoded);statements.push(db.prepare("INSERT INTO indexer_state VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET last_block=MAX(last_block,excluded.last_block),updated_at=excluded.updated_at").bind(cursorScope,end,Date.now()));await db.batch(statements);
    logsProcessed+=logs.length;start=end+1;
  }
  if(!db&&start>safeLatest)statelessSnapshots.set(scope,{fromBlock,through:safeLatest,events});
  let {listings,offers,activity}=replayEvents(events);
  if(db){
    const result=await db.batch([
      db.prepare(`SELECT id,chain_id AS chainId,nft_address AS nftAddress,token_id AS tokenId,seller,price,transaction_hash AS transactionHash,created_block AS createdBlock,updated_block AS updatedBlock,
          (SELECT a.timestamp FROM marketplace_v3_activity a
           WHERE a.scope=l.scope AND a.nft_address=l.nft_address AND a.token_id=l.token_id
             AND a.seller=l.seller AND a.event_type='listed'
           ORDER BY a.block_number DESC,a.log_index DESC LIMIT 1) AS listedAt
          FROM marketplace_v3_listings l WHERE scope=? AND active=1`).bind(scope),
      db.prepare("SELECT id,chain_id AS chainId,nft_address AS nftAddress,token_id AS tokenId,buyer,amount,expires_at AS expiresAt,status,transaction_hash AS transactionHash,block_number AS blockNumber FROM marketplace_v3_offers WHERE scope=? AND status='active'").bind(scope),
      db.prepare("SELECT id,chain_id AS chainId,event_type AS eventType,nft_address AS nftAddress,token_id AS tokenId,seller,buyer,price,marketplace_fee AS marketplaceFee,royalty_recipient AS royaltyRecipient,royalty_amount AS royaltyAmount,transaction_hash AS transactionHash,block_number AS blockNumber,log_index AS logIndex,timestamp FROM marketplace_v3_activity WHERE scope=? ORDER BY block_number DESC,log_index DESC LIMIT 100").bind(scope),
    ]);
    const editions=await db.batch([
      db.prepare(`SELECT id,chain_id AS chainId,nft_address AS nftAddress,token_id AS tokenId,seller,price,quantity,'ERC-1155' AS tokenType,transaction_hash AS transactionHash,created_block AS createdBlock,updated_block AS updatedBlock,
          (SELECT a.timestamp FROM marketplace_v3_activity a
           WHERE a.scope=l.scope AND a.nft_address=l.nft_address AND a.token_id=l.token_id
             AND a.seller=l.seller AND a.event_type='listed'
           ORDER BY a.block_number DESC,a.log_index DESC LIMIT 1) AS listedAt
          FROM marketplace_v4_editions l WHERE scope=? AND quantity!='0'`).bind(scope),
      db.prepare("SELECT id,chain_id AS chainId,nft_address AS nftAddress,token_id AS tokenId,buyer,amount,quantity,expires_at AS expiresAt,status,'ERC-1155' AS tokenType,transaction_hash AS transactionHash,block_number AS blockNumber FROM marketplace_v5_edition_offers WHERE scope=? AND status='active'").bind(scope),
    ]);
    listings=[...result[0].results,...editions[0].results] as Listing[];offers=[...result[1].results,...editions[1].results] as IndexedOffer[];activity=result[2].results as Activity[];
  }
  if (db && chainId===137) {
    const [rows] = await db.batch([db.prepare(`SELECT id,chain_id AS chainId,nft_address AS nftAddress,token_id AS tokenId,seller,price,
      transaction_hash AS transactionHash,created_block AS createdBlock,updated_block AS updatedBlock
      FROM marketplace_v3_listings WHERE scope=? AND active=1`).bind(scope+":WETH")]);
    for (const row of rows.results) listings.push({...row,id:row.id+":weth",currency:"WETH"} as Listing);
  }
  let verificationFailed=false;
  const verified=await mapLimit(listings,rpcConcurrency,async item=>{
    try{
      const args=[item.nftAddress,BigInt(item.tokenId)] as const;
      if(item.tokenType==="ERC-1155"){
        const [current,balance,approved]=await withVerificationRetry(()=>Promise.all([
          verificationClient.readContract({address,abi:marketplaceAbi,functionName:"getEditionListing",args:[...args,item.seller]}),
          verificationClient.readContract({address:item.nftAddress,abi:erc1155Abi,functionName:"balanceOf",args:[item.seller,args[1]]}),
          verificationClient.readContract({address:item.nftAddress,abi:erc1155Abi,functionName:"isApprovedForAll",args:[item.seller,address]}),
        ]));
        const quantity=current.quantity<balance?current.quantity:balance;
        return quantity>0n&&current.unitPrice>0n&&approved?{...item,quantity:String(quantity),price:String(current.unitPrice)}:null;
      }
      const current=item.currency
        ? await withVerificationRetry(()=>verificationClient.readContract({address,abi:marketplaceAbi,functionName:"getTokenListing",args}))
        : await withVerificationRetry(()=>verificationClient.readContract({address,abi:marketplaceAbi,functionName:"getListing",args}));
      if ("paymentToken" in current && (String(current.paymentToken).toLowerCase()!==polygonWeth.toLowerCase() ||
        !await verificationClient.readContract({address,abi:marketplaceAbi,functionName:"allowedPaymentTokens",args:[polygonWeth]}))) return null;
      if(current.price===0n||current.seller.toLowerCase()!==item.seller.toLowerCase())return null;
      const liveListing={...item,price:String(current.price)};
      const owner=await withVerificationRetry(()=>verificationClient.readContract({address:item.nftAddress,abi:erc721Abi,functionName:"ownerOf",args:[args[1]]}));
      if(owner.toLowerCase()!==item.seller.toLowerCase())return null;
      const approvedForAll=await withVerificationRetry(()=>verificationClient.readContract({address:item.nftAddress,abi:erc721Abi,functionName:"isApprovedForAll",args:[item.seller,address]}));
      if(approvedForAll)return liveListing;
      const approved=await withVerificationRetry(()=>verificationClient.readContract({address:item.nftAddress,abi:erc721Abi,functionName:"getApproved",args:[args[1]]}));
      return approved.toLowerCase()===address.toLowerCase()?liveListing:null;
    }catch(error){if(!isContractRevert(error))verificationFailed=true;return null;}
  });
  const checked=verified.filter((item):item is Listing=>item!==null).sort((a,b)=>b.updatedBlock-a.updatedBlock);
  const active=checked.filter(item=>!item.currency);
  const caughtUp=start>safeLatest&&(!!db||fromBlock===deployBlock);
  return {stale:false,verificationFailed,tokenActivity:activity.filter(e=>e.currency).slice(-100),tokenListings:checked.filter(item=>item.currency),listings:active,collections:summarizeCollections(chainId,active),offers,activity:activity.filter(e=>!e.currency).sort((a,b)=>b.timestamp-a.timestamp||b.blockNumber-a.blockNumber||b.logIndex-a.logIndex).slice(0,100),sync:{safeLatest,syncedThrough:Math.min(start-1,safeLatest),caughtUp,logsProcessed},syncError:verificationFailed?"Some listings could not be verified and are hidden. Please retry.":scanError??null};
}
