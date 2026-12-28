import { savedPrices } from "@/lib/saved-prices";
import { env } from "@runtime-env";
import { createPublicClient, erc721Abi, fallback, http, isAddress, type Address } from "viem";
import { isMarketplaceChainId } from "@/lib/marketplace-chains";
import { chainConfig, legacyChainConfig, type RuntimeEnv } from "@/lib/server-marketplace-config";
import { parseCartId } from "@/lib/cart-listings";
import { marketplaceAbi } from "@/lib/marketplace-abi";
import { loadMarketplaceIndex, mapLimit } from "@/lib/marketplace-index";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const summaryCache = new Map<string, { body: string; expires: number }>();
const summaryHeaders = {
  "content-type": "application/json",
  "cache-control": "public, max-age=10, s-maxage=30",
};

export async function GET(request:Request){
  const query=new URL(request.url).searchParams;
  const chainId=Number(query.get("chainId")??109);
  const listingsOnly=query.get("view")==="listings";
  const discoverOnly=query.get("view")==="discover";
  const rankingsOnly=query.get("view")==="rankings";
  const profileOnly=query.get("view")==="profile";
  const fresh=query.get("fresh")==="1";
  if(!isMarketplaceChainId(chainId))return Response.json({error:"Unsupported chain",configured:false,listings:[],activity:[],offers:[]},{status:400});
  const runtime=env as unknown as RuntimeEnv,config=chainConfig(runtime,chainId);
  const base={chainId,chain:config.chain.name,currency:config.chain.currency,explorerUrl:config.chain.explorerUrl};
  if(config.chain.marketplaceStatus!=="live")return Response.json({...base,configured:false,status:"coming-soon",listings:[],collections:[],activity:[],offers:[],sync:null});
  const old=legacyChainConfig(runtime,chainId);
  const legacy=query.get("legacy")==="1";
  const selected=legacy&&old?old:config;
  if(legacy&&!old)return Response.json({...base,configured:false,listings:[],collections:[],activity:[],offers:[],sync:null},{status:404});
  if(!isAddress(selected.address,{strict:false})||!/^\d+$/.test(selected.deployBlock))return Response.json({...base,configured:false,listings:[],collections:[],activity:[],offers:[],sync:null});
  if(query.get("view")==="config")return Response.json(
    {...base,configured:true,marketplaceAddress:selected.address},
    {headers:{"cache-control":"no-store"}},
  );
  if (query.get("view") === "cart") {
    const ids = [...new Set(query.getAll("id"))];
    if (ids.length > 12 || ids.some(id => !parseCartId(id, chainId))) {
      return Response.json({ error: "Invalid cart items." }, { status: 400 });
    }
    const market = selected.address as Address;
    const urls = [...new Set([selected.rpcUrl, selected.fallbackRpcUrl].filter((url): url is string => !!url))];
    const client = createPublicClient({ transport: fallback(urls.map(url => http(url, { timeout: 2200, retryCount: 0, batch: true })), { retryCount: 0 }) });
    const issues: Record<string, string> = {};
    const checked = await mapLimit(ids, 6, async id => {
      const { nftAddress, tokenId } = parseCartId(id, chainId)!;
      const token = BigInt(tokenId);
      try {
        const listing = await client.readContract({ address: market, abi: marketplaceAbi, functionName: "getListing", args: [nftAddress, token] });
        if (!listing.price) { issues[id] = "Listing no longer available."; return null; }
        const [owner, approved, operator] = await Promise.all([
          client.readContract({ address: nftAddress, abi: erc721Abi, functionName: "ownerOf", args: [token] }),
          client.readContract({ address: nftAddress, abi: erc721Abi, functionName: "getApproved", args: [token] }),
          client.readContract({ address: nftAddress, abi: erc721Abi, functionName: "isApprovedForAll", args: [listing.seller, market] }),
        ]);
        if (owner.toLowerCase() !== listing.seller.toLowerCase()) { issues[id] = "This NFT changed owners."; return null; }
        if (!operator && approved.toLowerCase() !== market.toLowerCase()) { issues[id] = "Seller transfer approval is missing."; return null; }
        return { id, chainId, nftAddress, tokenId, seller: listing.seller, price: String(listing.price), transactionHash: "0x", updatedBlock: 0 };
      } catch {
        issues[id] = "Could not verify this NFT. Refresh to retry.";
        return null;
      }
    });
    return Response.json({ ...base, configured: true, marketplaceAddress: market, listings: checked.filter(item => item !== null), issues, activity: [], sync: { caughtUp: true } }, { headers: { "cache-control": "no-store" } });
  }
  const includeTokens=query.get("tokens")==="1";
  const summaryKey = `${includeTokens}:${query.get("view")}:${chainId}:${selected.address.toLowerCase()}:${selected.deployBlock}:${legacy}`;
  const summaryView = discoverOnly || rankingsOnly || profileOnly;
  const cached = summaryView && !fresh ? summaryCache.get(summaryKey) : undefined;
  if (cached && cached.expires > Date.now()) return new Response(cached.body, { headers: summaryHeaders });
  try{
    const index=await loadMarketplaceIndex(selected,runtime.DB,summaryView&&!fresh);
    const active=[...index.listings,...(index.tokenListings??[])];
    const lastPrices=!legacy && runtime.DB && !rankingsOnly && !listingsOnly
      ? await savedPrices(runtime.DB,chainId,selected.address,active).catch(()=>[]) : [];
    const result={...index,lastPrices,listings:includeTokens ? active : index.listings};
    const healthy = !result.stale && !result.syncError && result.sync.caughtUp;
    function summaryResponse(body: string) {
      if (healthy) {
        if (summaryCache.size >= 32) summaryCache.delete(summaryCache.keys().next().value!);
        summaryCache.set(summaryKey, { body, expires: Date.now() + 15000 });
      }
      return new Response(body, { headers: healthy && !fresh ? summaryHeaders : { "content-type": "application/json", "cache-control": "no-store" } });
    }
    if (profileOnly) {
      return summaryResponse(JSON.stringify({
        configured: true,
        stale: result.stale,
        lastPrices, listings: result.listings,
        activity: result.activity,
        sync: { caughtUp: result.sync.caughtUp },
        syncError: result.syncError,
      }));
    }
    if (rankingsOnly) {
      const salesByAddress: Record<string, number> = {};
      for (const event of result.activity) {
        if (!event.nftAddress || !["sold", "offer_accepted"].includes(event.eventType)) continue;
        const address = event.nftAddress.toLowerCase();
        salesByAddress[address] = (salesByAddress[address] ?? 0) + 1;
      }
      return summaryResponse(JSON.stringify({
        collections: result.collections,
        salesByAddress,
        incomplete: !healthy,
      }));
    }
    if(discoverOnly){
      const body = JSON.stringify({
        chainId,configured:true,legacy,lastPrices,stale:result.stale,verifiedAt:result.verifiedAt,collections:result.collections,
        listings:result.listings.map(({id,chainId,nftAddress,tokenId,seller,price,transactionHash,createdBlock,updatedBlock,listedAt,tokenType,quantity,currency})=>({id,chainId,nftAddress,tokenId,seller,price,transactionHash,createdBlock,updatedBlock,listedAt,tokenType,quantity,currency,legacy})),
        activity:result.activity.filter(item=>item.eventType==="sold"||item.eventType==="offer_accepted").slice(0,20).map(({id,chainId,eventType,nftAddress,tokenId,seller,buyer,price,transactionHash,blockNumber,logIndex,timestamp})=>({id,chainId,eventType,nftAddress,tokenId,seller,buyer,price,transactionHash,blockNumber,logIndex,timestamp})),
        sync:{caughtUp:result.sync.caughtUp},syncError:result.syncError,
      });
      return summaryResponse(body);
    }
    if(listingsOnly){
      return Response.json({
        chainId,stale:result.stale,syncError:result.syncError,
        listings:result.listings.map(({id,chainId,nftAddress,tokenId,price,currency})=>({id,chainId,nftAddress,tokenId,price,currency,legacy})),
      },{headers:{"cache-control":"public, max-age=0, s-maxage=30, stale-while-revalidate=30"}});
    }
    return Response.json({...base,configured:true,marketplaceAddress:selected.address,legacyMarketplaceAddress:old?.address??null,...result},{headers:{"cache-control":"public, max-age=0, s-maxage=15, stale-while-revalidate=30"}});
  }catch(error){
    // viem errors contain full RPC URLs, which can embed private API credentials.
    const message=String(error);
    const syncError=/archive|pruned|personal token/i.test(message)?"Historical indexing needs an archive-capable RPC provider for this network.":/429|rate limit|compute units/i.test(message)?"The network provider rate limit was reached. Indexing will resume on retry.":runtime.DB?"The network indexer is temporarily unavailable. Saved indexing progress is retained; please retry.":"The network indexer is temporarily unavailable. Historical completeness requires a persistent database on this host.";
    return Response.json({...base,configured:true,marketplaceAddress:selected.address,legacyMarketplaceAddress:old?.address??null,listings:[],collections:[],activity:[],offers:[],sync:null,syncError},{status:503,headers:{"cache-control":"no-store"}});
  }
}
