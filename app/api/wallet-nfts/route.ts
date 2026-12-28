import { magazineMetadata } from "@/lib/shib-magazine-cover";
import { magazinePage, rpcHoldings } from "@/lib/wallet-rpc-holdings";
import { isShibMagazine, shibMagazine } from "@/lib/shib-magazine";
import { getAddress } from "viem";
import {
  getMarketplaceChain,
  isMarketplaceChainId,
  tokenUrl,
  type MarketplaceChainId,
} from "@/lib/marketplace-chains";
import { env } from "@runtime-env";
import { directIpfsImageUrl, nftMedia } from "@/lib/nft-media";
import { arcAnimation, arcImage, getArcWalletNfts } from "@/lib/opensea-nft";

export const dynamic = "force-dynamic";

// Safety ceiling for unusually large wallets; normal pagination stops as soon
// as the explorer reports that no next page remains.
const MAX_PAGES = 100;
const PAGE_SIZE = 50;
type ExplorerAttribute = {
  trait_type?: string | null;
  value?: string | number | boolean | null;
};

type ExplorerNft = {
  id?: string | number;
  value?: string | null;
  token_type?: string | null;
  image_url?: string | null;
  media_url?: string | null;
  thumbnails?: { image_url?: string | null; image?: string | null } | null;
  external_app_url?: string | null;
  metadata?: {
    name?: string | null;
    image?: string | null;
    image_url?: string | null;
    image_data?: string | null;
    animation_url?: string | null;
    description?: string | null;
    external_url?: string | null;
    attributes?: ExplorerAttribute[] | null;
  } | null;
  token?: {
    address_hash?: string;
    address?: string;
    name?: string | null;
    symbol?: string | null;
    type?: string | null;
  } | null;
};

type ExplorerPage = {
  items?: ExplorerNft[];
  next_page_params?: Record<string, string | number | null> | null;
};

type AlchemyNft = {
  contract?: { address?: string; name?: string | null; symbol?: string | null };
  tokenId?: string;
  tokenType?: string;
  name?: string | null;
  description?: string | null;
  image?: { cachedUrl?: string | null; thumbnailUrl?: string | null; pngUrl?: string | null; originalUrl?: string | null };
  raw?: { metadata?: { image?: string | null; animation_url?: string | null; external_url?: string | null; attributes?: ExplorerAttribute[] | null } };
  balance?: string;
};

type AlchemyPage = { ownedNfts?: AlchemyNft[]; pageKey?: string | null };

type EbisuNft = {
  nftId?: string; nftAddress?: string; chain?: number; owner?: string; burnt?: boolean;
  is1155?: boolean; balance?: string; collectionName?: string;
  collection?: { name?: string }; name?: string; image?: string; original_image?: string;
  description?: string; attributes?: ExplorerAttribute[];
};
type EbisuPage = { nfts?: EbisuNft[]; page?: number; totalPages?: number; totalCount?: number };

type WalletNft = {
  contractAddress: string;
  tokenId: string;
  tokenType: string;
  quantity: string;
  name: string | null;
  collection: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  description: string | null;
  externalUrl: string | null;
  explorerUrl: string;
  chainId: MarketplaceChainId;
  traits: Array<{ type: string; value: string }>;
};

function mediaUrl(value: string | null | undefined) {
  if (!value) return null;
  if (value.startsWith("ipfs://ipfs/")) return `https://ipfs.io/ipfs/${value.slice(12)}`;
  if (value.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${value.slice(7)}`;
  if (value.startsWith("ar://")) return `https://arweave.net/${value.slice(5)}`;
  if (value.startsWith("http://")) return `https://${value.slice(7)}`;
  return value;
}

function embeddedImage(value: string | null | undefined) {
  if (!value) return null;
  if (value.trimStart().startsWith("<svg")) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(value)}`;
  }
  return mediaUrl(value);
}

function metadataImageFallback(chainId: MarketplaceChainId, contractAddress: string, tokenId: string) {
  const params = new URLSearchParams({ chainId: String(chainId), contract: contractAddress, tokenId });
  return `/api/nft-image?${params}`;
}

function marketplaceImageUrl(source: string | null, chainId: MarketplaceChainId, contractAddress: string, tokenId: string) {
  if (!source) return metadataImageFallback(chainId, contractAddress, tokenId);
  if (source.startsWith("data:")) return source;
  const ipfsImage = directIpfsImageUrl(source);
  if (ipfsImage && chainId !== 109 && chainId !== 137 && chainId !== 8453) return ipfsImage;
  const params = new URLSearchParams({ chainId: String(chainId), contract: contractAddress, tokenId, source });
  return `/api/nft-image?${params}`;
}

function explorerCandidates(chainId: MarketplaceChainId) {
  const chain = getMarketplaceChain(chainId);
  const runtime = env as unknown as Record<string, string | undefined>;
  const configured = runtime[`${chain.slug.toUpperCase()}_EXPLORER_API_URL`]?.trim().replace(/\/+$/, "");
  const blockscoutKey = runtime.BLOCKSCOUT_API_KEY?.trim();
  const proUrl = `https://api.blockscout.com/${chainId}/api/v2`;
  const candidates: Array<{ url: string; apiKey?: string }> = [];

  for (const url of [configured, chainId === 56 ? undefined : chain.explorerApiUrl]) {
    if (!url || candidates.some(candidate => candidate.url === url)) continue;
    if (url === proUrl && !blockscoutKey) continue;
    candidates.push({ url, apiKey: url === proUrl ? blockscoutKey : undefined });
  }
  if (blockscoutKey && !candidates.some(candidate => candidate.url === proUrl)) {
    candidates.push({ url: proUrl, apiKey: blockscoutKey });
  }

  return candidates;
}

function addExplorerItem(nfts: Map<string, WalletNft>, item: ExplorerNft, chainId: MarketplaceChainId) {
  const contractAddress = item.token?.address_hash ?? item.token?.address;
  if (!contractAddress || !/^0x[0-9a-f]{40}$/i.test(contractAddress) || item.id == null || !/^(?:[0-9]+|0x[0-9a-f]+)$/i.test(String(item.id))) return false;

  const tokenId = BigInt(item.id).toString();
  const key = `${contractAddress.toLowerCase()}:${tokenId}`;
  const explorerImage =
    mediaUrl(item.metadata?.image ?? item.metadata?.image_url ?? item.image_url ?? item.media_url ?? item.thumbnails?.image_url ?? item.thumbnails?.image) ??
    embeddedImage(item.metadata?.image_data);
  const media = nftMedia(explorerImage, mediaUrl(item.metadata?.animation_url ?? item.media_url));
  nfts.set(key, {
    contractAddress,
    tokenId,
    tokenType: item.token_type ?? item.token?.type ?? "ERC-721",
    quantity: item.value ?? "1",
    name: item.metadata?.name ?? null,
    collection: item.token?.name ?? item.token?.symbol ?? null,
    imageUrl: media.imageUrl || (chainId === 109 && !media.videoUrl) ? marketplaceImageUrl(media.imageUrl, chainId, contractAddress, tokenId) : null,
    videoUrl: media.videoUrl,
    description: item.metadata?.description ?? null,
    externalUrl: mediaUrl(item.metadata?.external_url ?? item.external_app_url),
    explorerUrl: tokenUrl(chainId, contractAddress, tokenId),
    chainId,
    traits: (item.metadata?.attributes ?? []).flatMap((attribute) =>
      attribute.trait_type && attribute.value !== null && attribute.value !== undefined
        ? [{ type: attribute.trait_type, value: String(attribute.value) }]
        : [],
    ),
  });
  return true;
}

function hasImageSource(imageUrl: string | null) {
  if (!imageUrl) return false;
  if (imageUrl.startsWith("data:image/")) return true;
  try { return new URL(imageUrl, "https://marketplace.local").searchParams.has("source"); }
  catch { return false; }
}

function mergeNfts(target: Map<string, WalletNft>, incoming: WalletNft[]) {
  for (const nft of incoming) {
    const key = `${nft.contractAddress.toLowerCase()}:${nft.tokenId}`;
    const current = target.get(key);
    if (!current) { target.set(key, nft); continue; }
    target.set(key, {
      ...current,
      name: current.name ?? nft.name,
      collection: current.collection ?? nft.collection,
      description: current.description ?? nft.description,
      externalUrl: current.externalUrl ?? nft.externalUrl,
      traits: current.traits.length ? current.traits : nft.traits,
      imageUrl: hasImageSource(current.imageUrl) ? current.imageUrl : nft.imageUrl ?? current.imageUrl,
      videoUrl: current.videoUrl ?? nft.videoUrl,
    });
  }
}

async function fetchNftProvider(url: string) {
  for(let attempt=0;attempt<3;attempt++){
    try{
      const response=await fetch(url,{
        headers:{accept:"application/json"},
        signal:AbortSignal.timeout(15_000),
        next:{revalidate:30},
      });
      if(response.ok||![429,500,502,503,504].includes(response.status)||attempt===2)return response;
    }catch(error){if(attempt===2)throw error;}
    await new Promise(resolve=>setTimeout(resolve,400*(attempt+1)));
  }
  throw new Error("NFT provider retries exhausted");
}

async function fetchFromExplorer(
  apiUrl: string,
  apiKey: string | undefined,
  address: string,
  chainId: MarketplaceChainId,
  pageLimit = MAX_PAGES,
) {
  const nfts = new Map<string, WalletNft>();
  let pageParams: Record<string, string | number | null> | null = null;
  const seen=new Set<string>();
  let complete=false;
  let warning="";
  try {
  for (let page = 0; page < pageLimit; page += 1) {
    const params = new URLSearchParams({ type: "ERC-721,ERC-1155", items_count: String(PAGE_SIZE) });
    if (apiKey) params.set("apikey", apiKey);
    for (const [key, value] of Object.entries(pageParams ?? {})) {
      if (value !== null) params.set(key, String(value));
    }

    const response = await fetchNftProvider(`${apiUrl}/addresses/${address}/nft?${params}`);
    if (!response.ok) throw new Error(`explorer returned ${response.status}`);

    const payload = (await response.json()) as ExplorerPage;
    if (!Array.isArray(payload.items)) throw new Error("explorer returned an invalid NFT response");
    for (const item of payload.items) {
      if(!addExplorerItem(nfts,item,chainId))warning="Explorer omitted an NFT identifier.";
    }
    pageParams = payload.next_page_params ?? null;
    if (!pageParams) {complete=!warning;break;}
    const cursor=JSON.stringify(pageParams);
    if(seen.has(cursor))throw new Error("Explorer repeated its pagination cursor");
    seen.add(cursor);
  }
  } catch(error) { warning=error instanceof Error?error.message:"Explorer pagination interrupted"; }
  return {nfts:[...nfts.values()],complete,warning:complete?"":warning||"Explorer pagination limit reached; some holdings may be missing."};
}

const ALCHEMY_NETWORKS: Partial<Record<MarketplaceChainId, string>> = {
  1: "eth-mainnet",
  137: "polygon-mainnet",
  8453: "base-mainnet",
  4663: "robinhood-mainnet",
  33139: "apechain-mainnet",
  56: "bnb-mainnet",
  7777777: "zora-mainnet",
};

async function fetchFromAlchemy(address: string, chainId: MarketplaceChainId, apiKey: string) {
  const network = ALCHEMY_NETWORKS[chainId];
  if (!network) throw new Error("network is not supported by Alchemy NFT API");

  const nfts = new Map<string, WalletNft>();
  let pageKey: string | null = null;
  const seen=new Set<string>();
  let complete=false;
  let warning="";
  try {
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({ owner: address, withMetadata: "true", pageSize: "100" });
    if (pageKey) params.set("pageKey", pageKey);
    const response = await fetchNftProvider(`https://${network}.g.alchemy.com/nft/v3/${apiKey}/getNFTsForOwner?${params}`);
    if (!response.ok) throw new Error(`Alchemy returned ${response.status}`);
    const payload = (await response.json()) as AlchemyPage;
    if(!Array.isArray(payload.ownedNfts))throw new Error("Invalid Alchemy NFT response");
    for (const item of payload.ownedNfts ?? []) {
      const contractAddress = item.contract?.address;
      if (!contractAddress || item.tokenId === undefined) continue;
      const tokenId = item.tokenId.startsWith("0x") ? BigInt(item.tokenId).toString() : String(item.tokenId);
      const key = `${contractAddress.toLowerCase()}:${tokenId}`;
      const source = mediaUrl(item.raw?.metadata?.image ?? item.image?.originalUrl ?? item.image?.cachedUrl ?? item.image?.pngUrl ?? item.image?.thumbnailUrl);
      const media = nftMedia(source, mediaUrl(item.raw?.metadata?.animation_url));
      nfts.set(key, {
        contractAddress,
        tokenId,
        tokenType: item.tokenType ?? "ERC-721",
        quantity: item.balance ?? "1",
        name: item.name ?? null,
        collection: item.contract?.name ?? item.contract?.symbol ?? null,
        imageUrl: media.imageUrl ? marketplaceImageUrl(media.imageUrl, chainId, contractAddress, tokenId) : null,
        videoUrl: media.videoUrl,
        description: item.description ?? null,
        externalUrl: mediaUrl(item.raw?.metadata?.external_url),
        explorerUrl: tokenUrl(chainId, contractAddress, tokenId),
        chainId,
        traits: (item.raw?.metadata?.attributes ?? []).flatMap((attribute) =>
          attribute.trait_type && attribute.value !== null && attribute.value !== undefined
            ? [{ type: attribute.trait_type, value: String(attribute.value) }]
            : [],
        ),
      });
    }
    pageKey = payload.pageKey ?? null;
    if (!pageKey) {complete=true;break;}
    if(seen.has(pageKey))throw new Error("Alchemy repeated its pagination cursor");
    seen.add(pageKey);
  }
  } catch(error) { warning=error instanceof Error?error.message:"Alchemy pagination interrupted"; }
  return {nfts:[...nfts.values()],complete,warning:complete?"":warning||"Alchemy pagination limit reached; some holdings may be missing."};
}

async function fetchFromEbisu(address:string){
  const nfts=new Map<string,WalletNft>();
  let complete=false,warning="";
  try{
    for(let page=1;page<=MAX_PAGES;page++){
      // Include unreviewed collections (code 4) in wallet holdings. Ebisu's
      // default 0,1 filter hides NFTs that a wallet actually owns.
      const params=new URLSearchParams({wallet:address,page:String(page),pageSize:"100",blacklist:"0,1,4"});
      const response=await fetchNftProvider(`https://api.ebisusbay.com/v2/wallets?${params}`);
      if(!response.ok)throw new Error(`Cronos wallet provider returned ${response.status}`);
      const payload=await response.json() as EbisuPage;
      const totalPages=payload.totalPages;
      if(!Array.isArray(payload.nfts)||typeof totalPages!=="number"||!Number.isInteger(totalPages)||totalPages<1||payload.page!==page)
        throw new Error("Cronos wallet provider returned an invalid page");
      for(const item of payload.nfts){
        if(item.chain!==25||item.burnt||item.owner?.toLowerCase()!==address.toLowerCase()||!item.nftAddress||!item.nftId||!/^\d+$/.test(item.nftId))continue;
        let contract:string;
        try{contract=getAddress(item.nftAddress);}catch{continue;}
        const quantity=item.is1155?item.balance??"0":"1";
        if(!/^\d+$/.test(quantity)||BigInt(quantity)===0n)continue;
        const tokenId=item.nftId,source=mediaUrl(item.original_image??item.image);
        nfts.set(`${contract.toLowerCase()}:${tokenId}`,{
          contractAddress:contract,tokenId,tokenType:item.is1155?"ERC-1155":"ERC-721",quantity,
          name:item.name??null,collection:item.collectionName??item.collection?.name??null,
          imageUrl:marketplaceImageUrl(source,25,contract,tokenId),videoUrl:null,description:item.description??null,
          externalUrl:null,explorerUrl:tokenUrl(25,contract,tokenId),chainId:25,
          traits:(item.attributes??[]).flatMap(attribute=>attribute.trait_type&&attribute.value!==null&&attribute.value!==undefined?[{type:attribute.trait_type,value:String(attribute.value)}]:[]),
        });
      }
      if(page>=totalPages){complete=true;break;}
    }
  }catch(error){warning=error instanceof Error?error.message:"Cronos wallet pagination interrupted";}
  return {nfts:[...nfts.values()],complete,warning:complete?"":warning||"Cronos wallet provider pagination limit reached"};
}

export async function GET(request: Request) {
  const query=new URL(request.url).searchParams;
  const owner = query.get("owner");
  const compact = query.get("view") === "compact";
  const outputNfts = (nfts: WalletNft[]) => nfts.map(nft => {
    const {chainId, contractAddress, tokenId} = nft;
    const item = isShibMagazine(chainId, contractAddress) ? {
      ...nft,
      collection: nft.collection?.trim() || shibMagazine.name,
      imageUrl: nft.imageUrl || `/api/nft-image?${new URLSearchParams({chainId: String(chainId), contract: contractAddress, tokenId})}`,
      ...magazineMetadata(chainId, contractAddress, tokenId),
    } : nft;
    if (!item.imageUrl && !item.videoUrl) item.imageUrl=metadataImageFallback(chainId,contractAddress,tokenId);
    if (!compact) return item;
    const {tokenType, quantity, name, collection, imageUrl, videoUrl} = item;
    return {chainId, contractAddress, tokenId, tokenType, quantity, name, collection, imageUrl, videoUrl};
  });
  const requestedChainId = Number(query.get("chainId") ?? 109);
  if (!owner) return Response.json({ error: "A wallet address is required." }, { status: 400 });
  if (!isMarketplaceChainId(requestedChainId)) {
    return Response.json({ error: "Unsupported chain." }, { status: 400 });
  }

  let address: string;
  try {
    address = getAddress(owner);
  } catch {
    return Response.json({ error: "Invalid wallet address." }, { status: 400 });
  }

  const chainId: MarketplaceChainId = requestedChainId;
  const chain = getMarketplaceChain(chainId);
  if (chainId===109 && query.get("magazine")==="1") {
    const offset=Number(query.get("offset")??0);
    if(!Number.isSafeInteger(offset)||offset<0)return Response.json({error:"Invalid offset."},{status:400});
    try{
      const contractAddress=shibMagazine.contract;
      const page=await magazinePage(getAddress(address),(env as unknown as Record<string,string>).SHIBARIUM_RPC_URL || chain.rpcUrl,contractAddress,offset);
      const nfts=page.ids.map(tokenId=>({
        chainId,contractAddress,tokenId,tokenType:"ERC-721",quantity:"1",collection:shibMagazine.name,
        name:null,description:null,videoUrl:null,externalUrl:null,traits:[],
        imageUrl:metadataImageFallback(chainId,contractAddress,tokenId),
        explorerUrl:tokenUrl(chainId,contractAddress,tokenId),
      }));
      return Response.json({nfts:outputNfts(nfts),nextOffset:page.nextOffset,partialScan:page.incomplete,complete:!page.incomplete && page.nextOffset===null},
        {headers:{"Cache-Control":"private, no-store"}});
    }catch{return Response.json({error:"Magazine ownership lookup unavailable."},{status:503});}
  }
  if (chainId === 109 && query.get("preview") === "1") {
    const { nfts, complete } = await fetchFromExplorer(chain.explorerApiUrl, undefined, address, chainId, 1);
    return Response.json({ nfts: outputNfts(nfts), complete }, {
      headers: { "Cache-Control": "private, max-age=30" },
    });
  }
  const warnings: string[] = [];
  const runtime = env as unknown as Record<string, string | undefined>;
  const holdings = new Map<string, WalletNft>();
  const sources: string[] = [];
  let providerSucceeded = false;

  const paged=query.get("paged")==="1";
  const before=paged?query.get("before"):null;
  if(before!==null && before!=="latest" && !/^\d{1,12}$/.test(before))return Response.json({error:"Invalid block cursor."},{status:400});
  let nextBlock:string|null=null;

  // BNB has a public, rate-limited Alchemy endpoint. Prefer the server key.
  const nftKey = runtime.ALCHEMY_API_KEY?.trim() || (chainId === 56 ? "demo" : undefined);
  if (before===null && nftKey && ALCHEMY_NETWORKS[chainId]) {
    try {
      const {nfts,complete,warning} = await fetchFromAlchemy(address, chainId, nftKey);
      providerSucceeded ||= complete;
      if(warning)warnings.push(warning);
      mergeNfts(holdings, nfts);
      sources.push("alchemy");
      if (complete) {
        return Response.json(
          { owner: address, chainId, nfts:outputNfts(nfts), complete:true, source: "alchemy", explorerAddressUrl: `${chain.explorerUrl}/address/${address}`, warnings },
          { headers: { "Cache-Control": "private, max-age=30" } },
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown Alchemy error";
      warnings.push(`Alchemy: ${message}`);
    }
  }


  if (before===null && chainId === 5042 && runtime.OPENSEA_API_KEY) {
    try {
      const result = await getArcWalletNfts(address, runtime.OPENSEA_API_KEY);
      const nfts: WalletNft[] = result.nfts.flatMap(item => {
        if (!/^0x[0-9a-fA-F]{40}$/.test(item.contract) || !/^\d+$/.test(item.identifier)) return [];
        const media = nftMedia(mediaUrl(arcImage(item)), mediaUrl(arcAnimation(item)));
        return [{
          contractAddress: item.contract, tokenId: item.identifier,
          tokenType: item.token_standard?.toUpperCase() ?? "ERC-721", quantity: "1",
          name: item.name ?? null, collection: item.collection ?? null,
          imageUrl: media.imageUrl ? marketplaceImageUrl(media.imageUrl, chainId, item.contract, item.identifier) : null,
          videoUrl: media.videoUrl, description: item.description ?? null,
          externalUrl: item.opensea_url ?? null,
          explorerUrl: tokenUrl(chainId, item.contract, item.identifier), chainId,
          traits: (item.traits ?? []).flatMap(attribute => attribute.trait_type && attribute.value !== null && attribute.value !== undefined ? [{ type: attribute.trait_type, value: String(attribute.value) }] : []),
        }];
      });
      mergeNfts(holdings, nfts);
      sources.push("opensea");
      if (!result.complete) warnings.push("OpenSea returned a partial Arc wallet page.");
      // OpenSea omits NFTs hidden by the account, even with auto-hidden items
      // requested, so it cannot establish complete wallet coverage.
    } catch (error) {
      warnings.push(`OpenSea: ${error instanceof Error ? error.message : "Arc wallet lookup failed"}`);
    }
  }

  for (const candidate of before===null ? explorerCandidates(chainId) : []) {
    try {
      const {nfts,complete,warning} = await fetchFromExplorer(candidate.url, candidate.apiKey, address, chainId);
      providerSucceeded ||= complete;
      if(warning)warnings.push(warning);
      mergeNfts(holdings, nfts);
      sources.push(candidate.url);
      // A second explorer generally mirrors the first; continue only when the
      // first one returned no holdings at all.
      if (complete) break;
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown explorer error";
      warnings.push(`${candidate.url}: ${message}`);
    }
  }

  if (before===null && chainId === 25 && !providerSucceeded) {
    const result = await fetchFromEbisu(address);
    if (result.warning) warnings.push(result.warning);
    mergeNfts(holdings, result.nfts);
    sources.push(result.complete ? "ebisus-bay" : "ebisus-bay-partial");
  }

  const limitedNetwork = chainId === 25 || chainId === 5042;
  const coverageHint = limitedNetwork && !providerSucceeded
    ? `${chain.name} wallet discovery is limited. Add a missing NFT by contract address and token ID to check ownership.`
    : undefined;
  if (coverageHint) warnings.push(coverageHint);

  // Deliver indexed results first so a slow RPC cannot hide a partial page.
  if (!providerSucceeded && paged && before===null) {
    nextBlock="latest";
  } else if (!providerSucceeded && (paged || !holdings.size)) {
    try {
      // The default PublicNode URLs require a contract filter for transfer logs.
      const publicLogRpc:Partial<Record<MarketplaceChainId,string>>={
        1:"https://ethereum.reth.rs/rpc",56:"https://bsc.drpc.org",
        137:"https://polygon.drpc.org",8453:"https://base.drpc.org",
      };
      const configured=runtime[`${chain.slug.toUpperCase()}_RPC_URL`]?.trim();
      const rpcUrl=configured && configured!==chain.rpcUrl ? configured : publicLogRpc[chainId]??chain.rpcUrl;
      const end=before==="latest"?null:before===null?undefined:BigInt(before);
      const page=await rpcHoldings(getAddress(address),rpcUrl,chainId,end,Number(runtime[`${chain.slug.toUpperCase()}_RPC_SCAN_BLOCKS`]));
      mergeNfts(holdings,page.owned.map(item=>({
        ...item,chainId,name:null,collection:null,description:null,videoUrl:null,externalUrl:null,traits:[],
        imageUrl:metadataImageFallback(chainId,item.contractAddress,item.tokenId),
        explorerUrl:tokenUrl(chainId,item.contractAddress,item.tokenId),
      })));
      sources.push(chain.slug+"-rpc");
      nextBlock=paged?page.nextBlock:null;
      providerSucceeded=!page.incomplete && (paged || page.nextBlock===null);
      if(page.incomplete)warnings.push(`Some ${chain.name} transfers or balances could not be verified.`);
      if(!paged && page.nextBlock!==null)warnings.push("Older NFTs may require an indexed provider.");
    }catch{warnings.push(`${chain.name} RPC is unavailable. Retry to check wallet holdings.`);}
  }

  if (providerSucceeded || holdings.size>0 || nextBlock!==null) {
    return Response.json(
      { owner: address, chainId, nfts: outputNfts([...holdings.values()]), nextBlock, complete:providerSucceeded && nextBlock===null, partialScan:!providerSucceeded && nextBlock!=="latest", coverage: coverageHint ? "indexed-collections" : undefined, source: sources.join(", "), explorerAddressUrl: `${chain.explorerUrl}/address/${address}`, warnings },
      { headers: { "Cache-Control": "private, max-age=30" } },
    );
  }

  return Response.json(
    {
      owner: address,
      chainId,
      nfts: [],
      explorerAddressUrl: `${chain.explorerUrl}/address/${address}`,
      warnings,
      error: coverageHint ?? `Could not fully verify wallet holdings on ${chain.name}. Please retry.`,
    },
    { status: 502 },
  );
}
