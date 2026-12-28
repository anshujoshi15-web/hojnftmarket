"use client";

import { NftShareCard } from "./components/nft-share-card";
import { deadline, ExpiryField, ExpiryLabel } from "@/app/components/listing-expiry";
import { nftDisplayName } from "@/lib/nft-display-name";
import { browseOrigin } from "./components/browse-history";
import { NftAirdrop } from "./components/nft-airdrop";
import { NftReportLink } from "./components/nft-report-link";

import { saveCartPrice } from "@/lib/cart-price";

import { checkNftPurchase } from "@/lib/check-nft-purchase";

import { PurchaseSummary } from "@/app/components/purchase-summary";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronDown, Copy, ExternalLink, Heart, ImageIcon, RefreshCw, ShieldCheck, ShoppingCart, Tag, Wallet, TrendingUp, Activity, Layers, History, Info, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatEther, parseEther, erc20Abi, erc1155Abi, zeroAddress, type Address } from "viem";
import { useAccount, usePublicClient, useReadContract } from "wagmi";
import { favoriteId, useFavorite } from "./favorites";
import { getMarketplaceChain, isMarketplaceChainId, tokenUrl, transactionUrl, type MarketplaceChainId } from "@/lib/marketplace-chains";
import { marketplaceAbi, parseNativeAmount, polygonWeth, type IndexedOffer } from "@/lib/marketplace-abi";
import { inspectListing, loadListingMarketplace } from "@/lib/prepare-listing";
import { TransactionStatus, useMarketplaceTransaction } from "./components/use-marketplace-transaction";
import { OffersPanel } from "./components/offers-panel";
import { EditionTrading } from "./components/edition-trading";
import { NftPriceHistory } from "./components/nft-price-history";
import { notifyNFTPurchased } from "@/lib/notifications";
import { MARKETPLACE_REFRESH_INTERVAL, onMarketplaceUpdate } from "@/lib/marketplace-refresh";
import { UsdEstimate } from "./components/usd-estimate";
import { NftCardVideo } from "./components/nft-card-video";

type Nft={name:string|null;collection:string|null;imageUrl:string|null;videoUrl?:string|null;description:string|null;externalUrl:string|null;traits:Array<{type:string;value:string}>;error?:string};
type Listing={id:string;chainId:MarketplaceChainId;nftAddress:`0x${string}`;tokenId:string;seller:`0x${string}`;price:string;transactionHash:`0x${string}`;updatedBlock:number;tokenType?:"ERC-721"|"ERC-1155";quantity?:string};
type Activity={id:string;chainId:MarketplaceChainId;eventType:string;nftAddress:`0x${string}`|null;tokenId:string|null;seller:`0x${string}`|null;buyer:`0x${string}`|null;price:string|null;transactionHash:`0x${string}`;blockNumber:number};
type CollectionSummary={nftAddress:string;floorPrice:string;listingCount:number;latestBlock:number;sampleTokenId:string};
type Indexer={lastPrices?:import("@/lib/saved-prices").SavedPrice[];tokenListings?:Listing[];stale?:boolean;configured:boolean;marketplaceAddress?:`0x${string}`;listings:Listing[];offers?:IndexedOffer[];collections?:CollectionSummary[];activity:Activity[];sync?:{caughtUp:boolean}|null;syncError?:string|null};

const erc721Abi=[
  {type:"function",name:"ownerOf",stateMutability:"view",inputs:[{name:"tokenId",type:"uint256"}],outputs:[{name:"owner",type:"address"}]},
  {type:"function",name:"getApproved",stateMutability:"view",inputs:[{name:"tokenId",type:"uint256"}],outputs:[{name:"approved",type:"address"}]},
  {type:"function",name:"isApprovedForAll",stateMutability:"view",inputs:[{name:"owner",type:"address"},{name:"operator",type:"address"}],outputs:[{name:"approved",type:"bool"}]},
  {type:"function",name:"approve",stateMutability:"nonpayable",inputs:[{name:"to",type:"address"},{name:"tokenId",type:"uint256"}],outputs:[]},
] as const;
const erc1155SupplyAbi=[{type:"function",name:"totalSupply",stateMutability:"view",inputs:[{name:"id",type:"uint256"}],outputs:[{name:"",type:"uint256"}]}] as const;
const short=(value:string)=>`${value.slice(0,6)}…${value.slice(-4)}`;

export function NftPage({chainId,contract,tokenId,returnTo="/market",legacy=false}:{chainId:number;contract:string;tokenId:string;returnTo?:"/market"|"/profile";legacy?:boolean}){
  const router = useRouter();
  const [origin, setOrigin] = useState<string>();
  const returnHref = origin ?? (legacy ? `/legacy?chainId=${chainId}` : returnTo === "/profile" ? "/profile" : "/");
  function returnToPrevious(event: { preventDefault(): void }) {
    if (!browseOrigin()) return;
    event.preventDefault();
    router.back();
  }
  const valid=isMarketplaceChainId(chainId)&&/^0x[a-fA-F0-9]{40}$/.test(contract)&&/^\d+$/.test(tokenId);
  const marketChainId:MarketplaceChainId=isMarketplaceChainId(chainId)?chainId:109;
  const chain=getMarketplaceChain(marketChainId);
  const marketplaceLive=chain.marketplaceStatus==="live";
  const[nft,setNft]=useState<Nft|null>(null);
  const [indexChecked,setIndexChecked]=useState(false);
  const[indexer,setIndexer]=useState<Indexer|null>(null);
  const[walletCollectionItems,setWalletCollectionItems]=useState<Array<{tokenId:string;name:string;imageUrl:string|null;videoUrl?:string|null}>>([]);
  const thumbnailStripRef=useRef<HTMLDivElement>(null);
  const[walletCollectionLoading,setWalletCollectionLoading]=useState(false);
  const[walletCollectionMessage,setWalletCollectionMessage]=useState("");
  const [marketConfig, setMarketConfig] = useState<{key: string; address: Address}>();
  const configKey = `${marketChainId}:${legacy}`;
  const marketplaceAddress = marketConfig?.key === configKey ? marketConfig.address : zeroAddress;
  useEffect(() => {
    const controller = new AbortController();
    void loadListingMarketplace(marketChainId, legacy, controller.signal)
      .then(address => { if (!controller.signal.aborted) setMarketConfig({key: configKey, address}); })
      .catch(() => { if (!controller.signal.aborted) setMarketConfig({key: configKey, address: zeroAddress}); });
    return () => controller.abort();
  }, [marketChainId, legacy, configKey]);
  const[error,setError]=useState("");
  const[status,setStatus]=useState("");
  const[copied,setCopied]=useState(false);
  const[refreshing,setRefreshing]=useState(false);
  const[artFailed,setArtFailed]=useState(false);
  const[activeTab,setActiveTab]=useState<"details"|"orders"|"activity">("details");
  const[showListModal,setShowListModal]=useState(false);
  const [expiry,setExpiry]=useState("");
  const[listPrice,setListPrice]=useState("");
  const [payment, setPayment] = useState<"native" | "weth">("native");
  const[editingPrice,setEditingPrice]=useState(false);
  const[historyRefreshKey,setHistoryRefreshKey]=useState(0);
  const transaction=useMarketplaceTransaction(marketChainId);
  const listPending=transaction.pending;
  const favorite=useFavorite(favoriteId(chainId,contract,tokenId));
  const{address}=useAccount();
  const publicClient=usePublicClient({chainId:marketChainId});
  const nftAddress=contract as Address;
  const parsedTokenId=valid?BigInt(tokenId):0n;
  const displayTokenId=tokenId.length>20?`#${tokenId.slice(0,8)}…${tokenId.slice(-6)}`:`#${tokenId}`;
  const{data:isEdition,isError:standardReadFailed}=useReadContract({address:nftAddress,abi:erc1155Abi,functionName:"supportsInterface",args:["0xd9b67a26"],chainId:marketChainId,query:{enabled:valid}});
  const{data:editionSupply}=useReadContract({address:nftAddress,abi:erc1155SupplyAbi,functionName:"totalSupply",args:[parsedTokenId],chainId:marketChainId,query:{enabled:valid&&isEdition===true}});
  const erc721Candidate=isEdition===false||standardReadFailed;
  const{data:owner,isLoading:ownerLoading,refetch:refetchOwner}=useReadContract({address:nftAddress,abi:erc721Abi,functionName:"ownerOf",args:[parsedTokenId],chainId:marketChainId,query:{enabled:valid&&erc721Candidate,refetchInterval:30_000}});
  const{data:directListing,refetch:refetchListing,isLoading:listingLoading,dataUpdatedAt:listingCheckedAt,isError:listingReadFailed}=useReadContract({address:marketplaceAddress,abi:marketplaceAbi,functionName:"getListing",args:[nftAddress,parsedTokenId],chainId:marketChainId,query:{enabled:valid&&marketplaceLive&&marketplaceAddress!==zeroAddress&&erc721Candidate,refetchInterval:MARKETPLACE_REFRESH_INTERVAL}});
  const{data:marketVersion,isLoading:versionLoading}=useReadContract({address:marketplaceAddress,abi:marketplaceAbi,functionName:"marketplaceVersion",chainId:marketChainId,query:{enabled:valid&&marketplaceLive&&marketplaceAddress!==zeroAddress}});

  const polygonTokenMarket = valid && marketChainId === 137 && erc721Candidate && (marketVersion ?? 0n) >= 6n;
  const { data: wethAllowed } = useReadContract({
    address: marketplaceAddress, abi: marketplaceAbi, functionName: "allowedPaymentTokens", args: [polygonWeth],
    chainId: marketChainId, query: { enabled: polygonTokenMarket },
  });
  const { data: tokenListing, isLoading: tokenLoading, isError: tokenFailed, refetch: refetchTokenListing } = useReadContract({
    address: marketplaceAddress, abi: marketplaceAbi, functionName: "getTokenListing", args: [nftAddress, parsedTokenId],
    chainId: marketChainId, query: { enabled: polygonTokenMarket, refetchInterval: MARKETPLACE_REFRESH_INTERVAL },
  });
  const indexedWeth = marketChainId===137 && !indexer?.stale &&
    indexer?.marketplaceAddress?.toLowerCase()===marketplaceAddress.toLowerCase()
    ? indexer.tokenListings?.find(row=>row.nftAddress.toLowerCase()===contract.toLowerCase() && row.tokenId===tokenId)
    : undefined;
  const wethListing = polygonTokenMarket && tokenListing && tokenListing.price > 0n
    && tokenListing.paymentToken.toLowerCase() === polygonWeth.toLowerCase()
    && [owner, address].some(account => account?.toLowerCase() === tokenListing.seller.toLowerCase())
    ? tokenListing : !tokenListing && indexedWeth && (!owner || indexedWeth.seller.toLowerCase()===owner.toLowerCase())
      ? {seller:indexedWeth.seller,price:BigInt(indexedWeth.price),paymentToken:polygonWeth} : null;
  const listingCurrency = payment === "weth" ? "WETH" : chain.currency;

  useEffect(() => {
    const previous = browseOrigin();
    queueMicrotask(() => setOrigin(previous));
  }, [chainId, contract, tokenId, legacy]);

  const loadMetadata=useCallback(async(refresh=false)=>{
    const query=new URLSearchParams({chainId:String(chainId),contract,tokenId});
    if(refresh){query.set("refresh","1");query.set("t",String(Date.now()));}
    const response=await fetch(`/api/nft?${query}`,refresh?{cache:"no-store"}:undefined);
    const body=await response.json() as Nft;
    if(!response.ok)throw new Error(body.error??"NFT metadata is unavailable.");
    setNft(body);
    setArtFailed(false);
    setError("");
    return body;
  },[chainId,contract,tokenId]);

  useEffect(()=>{let active=true;void(async()=>{
    if(!valid){setError("This NFT link is not valid.");return;}
    void loadMetadata().catch(reason=>{
      if(active)setError(reason instanceof Error?reason.message:"NFT metadata is unavailable.");
    });
    try {
      const response=await fetch(`/api/indexer?chainId=${chainId}${legacy?"&legacy=1":""}`);
      if(response.ok){
        const snapshot=await response.json() as Indexer;
        if(active)setIndexer(snapshot);
      }
    } catch { /* The periodic indexer refresh retries independently of metadata. */ }
    finally { if(active)setIndexChecked(true); }
  })();return()=>{active=false;};},[chainId,loadMetadata,valid,legacy]);

  useEffect(()=>{
    if(!valid)return;
    let active=true,pending=false;
    async function refresh(){
      if(document.visibilityState!=="visible"||pending)return;
      pending=true;
      try{
        const response=await fetch(`/api/indexer?chainId=${chainId}${legacy?"&legacy=1":""}`);
        if(response.ok){const body=await response.json() as Indexer;if(active)setIndexer(body);}
      }catch{/* Keep the last verified floor while the indexer is temporarily unavailable. */}
      finally{pending=false;}
    }
    const timer=window.setInterval(()=>{void refresh();},MARKETPLACE_REFRESH_INTERVAL);
    const onFocus=()=>{void refresh();};
    window.addEventListener("focus",onFocus);
    const unsubscribe=onMarketplaceUpdate(updatedChain=>{if(updatedChain===chainId)void refresh();});
    return()=>{active=false;window.clearInterval(timer);window.removeEventListener("focus",onFocus);unsubscribe();};
  },[chainId,valid,legacy]);

  useEffect(()=>{
    if(!valid||!address){queueMicrotask(()=>{setWalletCollectionItems([]);setWalletCollectionLoading(false);setWalletCollectionMessage("");});return;}
    let active=true;
    const controller=new AbortController();
    queueMicrotask(()=>{if(active){setWalletCollectionItems([]);setWalletCollectionMessage("");}});
    async function loadWalletCollection(){
      setWalletCollectionLoading(true);
      try{
        const query=new URLSearchParams({owner:address!,chainId:String(chainId),view:"compact"});
        const response=await fetch(`/api/wallet-nfts?${query}`,{signal:controller.signal});
        if(!response.ok)throw new Error("Wallet NFTs are unavailable.");
        const body=await response.json() as {complete?:boolean;coverage?:string;nfts?:Array<{contractAddress:string;tokenId:string;quantity:string;name:string|null;imageUrl:string|null;videoUrl?:string|null}>};
        if(active){setWalletCollectionMessage(body.coverage==="indexed-collections"?"Showing NFTs from indexed collections; some may be missing.":body.complete===false?"Some wallet NFTs could not be checked yet. Refresh to try again.":"");setWalletCollectionItems((body.nfts??[])
          .filter(item=>item.contractAddress.toLowerCase()===contract.toLowerCase()&&BigInt(item.quantity)>0n)
          .map(item=>({tokenId:item.tokenId,name:item.name??`Token #${item.tokenId}`,imageUrl:item.imageUrl??(item.videoUrl?null:`/api/nft-image?${new URLSearchParams({chainId:String(chainId),contract,tokenId:item.tokenId})}`),videoUrl:item.videoUrl})));}
      }catch{if(active){setWalletCollectionItems([]);setWalletCollectionMessage("Wallet NFTs could not be loaded. Refresh to try again.");}}
      finally{if(active)setWalletCollectionLoading(false);}
    }
    void loadWalletCollection();
    const onFocus=()=>{if(!document.hidden)void loadWalletCollection();};
    window.addEventListener("focus",onFocus);
    return()=>{active=false;controller.abort();window.removeEventListener("focus",onFocus);};
  },[address,chainId,contract,tokenId,valid]);

  async function refreshMetadata(){
    if(refreshing||!valid)return;
    setRefreshing(true);
    setStatus("Refreshing NFT metadata…");
    try{
      const refreshed=await loadMetadata(true);
      setStatus(refreshed.imageUrl||refreshed.videoUrl?"Metadata rechecked. Artwork will reload if the collection source is available.":"Metadata refreshed. The collection has not supplied artwork yet.");
    }catch(reason){
      setStatus(reason instanceof Error?reason.message:"NFT metadata could not be refreshed.");
    }finally{setRefreshing(false);}
  }

  const listing=useMemo<Listing|null>(()=>{
    if(isEdition)return null;
    const indexed=indexer?.listings.find(item=>item.nftAddress.toLowerCase()===contract.toLowerCase()&&item.tokenId===tokenId);
    if(directListing){
      if(directListing.price===0n)return null;
      return {...indexed,id:indexed?.id??`${marketChainId}:${contract.toLowerCase()}:${tokenId}`,chainId:marketChainId,nftAddress:contract as Address,tokenId,seller:directListing.seller,price:String(directListing.price),transactionHash:indexed?.transactionHash??"0x",updatedBlock:indexed?.updatedBlock??0};
    }
    return indexer?.stale ? null : indexed??null;
  },[indexer,contract,tokenId,directListing,isEdition,marketChainId]);
  const activity=useMemo(()=>indexer?.activity.filter(item=>item.nftAddress?.toLowerCase()===contract.toLowerCase()&&item.tokenId===tokenId)??[],[indexer,contract,tokenId]);
  const [traitList,setTraitList]=useState(false);
  const [eventFilter,setEventFilter]=useState("");
  const galleryItems=useMemo(()=>{
    const items=new Map(walletCollectionItems.map(item=>[item.tokenId,item]));
    items.set(tokenId,{tokenId,name:nftDisplayName(nft?.name,nft?.collection,tokenId),imageUrl:nft?.imageUrl??null,videoUrl:nft?.videoUrl});
    for(const row of indexer?.listings??[]){
      if(items.size>=60)break;
      if(row.nftAddress.toLowerCase()!==contract.toLowerCase()||items.has(row.tokenId))continue;
      items.set(row.tokenId,{tokenId:row.tokenId,name:nftDisplayName(null,nft?.collection,row.tokenId),
        imageUrl:`/api/nft-image?chainId=${chainId}&contract=${contract}&tokenId=${row.tokenId}`});
    }
    return [...items.values()].filter(item=>/^\d+$/.test(item.tokenId)).sort((a,b)=>BigInt(a.tokenId)<BigInt(b.tokenId)?-1:1);
  },[walletCollectionItems,indexer,chainId,contract,tokenId,nft]);
  const relatedItems=galleryItems.filter(item=>item.tokenId!==tokenId);
  const bestOffer=indexer?.stale?0n:indexer?.offers?.reduce((best,o)=>
    o.nftAddress.toLowerCase()===contract.toLowerCase()&&o.tokenId===tokenId&&o.status==="active"&&
    o.expiresAt>Date.now()/1000&&BigInt(o.amount)>best?BigInt(o.amount):best,0n)??0n;
  const galleryIndex=galleryItems.findIndex(item=>item.tokenId===tokenId);
  const previousItem=galleryItems.length>1?galleryItems[galleryIndex<0?galleryItems.length-1:(galleryIndex-1+galleryItems.length)%galleryItems.length]:null;
  const nextItem=galleryItems.length>1?galleryItems[galleryIndex<0?0:(galleryIndex+1)%galleryItems.length]:null;
  const galleryHref=(id:string)=>`/nft/${chainId}/${contract}/${id}${legacy?"?legacy=1":returnTo==="/profile"?"?from=profile":""}`;
  useEffect(()=>{
    const strip=thumbnailStripRef.current;
    const active=strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if(strip&&active)strip.scrollTo({left:active.offsetLeft-strip.offsetLeft-(strip.clientWidth-active.clientWidth)/2,behavior:"smooth"});
  },[tokenId,galleryItems]);
  const lastSale=activity.find(item=>(["sold","offer_accepted"].includes(item.eventType))&&item.price);
  const isSeller=!!address&&!!listing&&address.toLowerCase()===listing.seller.toLowerCase();
  const isOwner=!!address&&!!owner&&address.toLowerCase()===owner.toLowerCase();
  const validListPrice=/^\d+(?:\.\d{1,18})?$/.test(listPrice.trim())&&Number(listPrice)>0;
  const listAmount=validListPrice?parseEther(listPrice.trim()):0n;
  const estimatedProceeds=listAmount-(listAmount*200n/10_000n);

  // Calculate collection floor price from active listings
  const collectionFloorWei=useMemo(()=>{
    const summary=indexer?.collections?.find(item=>item.nftAddress.toLowerCase()===contract.toLowerCase());
    const indexedFloor=summary?BigInt(summary.floorPrice):null;
    const visible=indexer?.listings.filter(item=>item.nftAddress.toLowerCase()===contract.toLowerCase())??[];
    const visibleFloor=visible.length?visible.reduce((minimum,item)=>BigInt(item.price)<minimum?BigInt(item.price):minimum,BigInt(visible[0].price)):null;
    if(indexedFloor===null)return visibleFloor;
    return visibleFloor!==null&&visibleFloor<indexedFloor?visibleFloor:indexedFloor;
  },[indexer,contract]);
  const collectionFloor=collectionFloorWei!==null?formatEther(collectionFloorWei):null;
  const completeFloor=!!indexer?.sync?.caughtUp&&!indexer.syncError;
  const floorDifference=collectionFloorWei!==null&&collectionFloorWei>0n&&validListPrice&&payment==="native"
    ? Number((listAmount-collectionFloorWei)*10_000n/collectionFloorWei)/100
    : null;

  const refreshTrading=useCallback(()=>{
    setHistoryRefreshKey(key=>key+1);
    void refetchOwner();
    void refetchListing();
    if (polygonTokenMarket) void refetchTokenListing();
    void fetch(`/api/indexer?chainId=${marketChainId}${legacy?"&legacy=1":""}`).then(async response=>{if(response.ok)setIndexer(await response.json() as Indexer);}).catch(()=>{});
  },[marketChainId,refetchOwner,refetchListing,refetchTokenListing,polygonTokenMarket,legacy]);
  async function buy(){
    if(!publicClient||!address||!listing||!owner||owner.toLowerCase()!==listing.seller.toLowerCase())return;
    const ok=await transaction.run("Purchase",async send=>{
      await checkNftPurchase(publicClient, marketplaceAddress, { ...listing, nftAddress });
      const receipt=await send({address:marketplaceAddress,abi:marketplaceAbi,functionName:"buyItem",args:[listing.nftAddress,BigInt(listing.tokenId)],value:BigInt(listing.price)});
      notifyNFTPurchased(address,nftDisplayName(nft?.name, nft?.collection, tokenId),formatEther(BigInt(listing.price)),chain.currency,marketChainId,receipt.transactionHash,nftAddress,tokenId);
    });
    if(ok)setIndexer(current=>current?{...current,listings:current.listings.filter(item=>item.id!==listing.id)}:current);
    refreshTrading();
  }
  async function cancelListing(){
    if(!listing)return;
    const ok=await transaction.run("Listing cancellation",async send=>{await send({address:marketplaceAddress,abi:marketplaceAbi,functionName:"cancelListing",args:[nftAddress,parsedTokenId]});});
    if(ok){setIndexer(current=>current?{...current,listings:current.listings.filter(item=>item.id!==listing.id)}:current);refreshTrading();}
  }
  async function tradeWeth(cancel = false) {
    if (!address || !publicClient || !wethListing) return;
    const ok = await transaction.run(cancel ? "WETH listing cancellation" : "WETH purchase", async send => {
      if (cancel) {
        await send({ address: marketplaceAddress, abi: marketplaceAbi, functionName: "cancelTokenItem", args: [nftAddress, parsedTokenId] });
        return;
      }
      const [live, liveOwner, balance, allowance, approved, operator, allowed] = await Promise.all([
        publicClient.readContract({ address: marketplaceAddress, abi: marketplaceAbi, functionName: "getTokenListing", args: [nftAddress, parsedTokenId] }),
        publicClient.readContract({ address: nftAddress, abi: erc721Abi, functionName: "ownerOf", args: [parsedTokenId] }),
        publicClient.readContract({ address: polygonWeth, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
        publicClient.readContract({ address: polygonWeth, abi: erc20Abi, functionName: "allowance", args: [address, marketplaceAddress] }),
        publicClient.readContract({ address: nftAddress, abi: erc721Abi, functionName: "getApproved", args: [parsedTokenId] }),
        publicClient.readContract({ address: nftAddress, abi: erc721Abi, functionName: "isApprovedForAll", args: [wethListing.seller, marketplaceAddress] }),
        publicClient.readContract({ address: marketplaceAddress, abi: marketplaceAbi, functionName: "allowedPaymentTokens", args: [polygonWeth] }),
      ]);
      if (!allowed || live.price !== wethListing.price || live.paymentToken.toLowerCase() !== polygonWeth.toLowerCase()
        || live.seller.toLowerCase() !== wethListing.seller.toLowerCase() || liveOwner.toLowerCase() !== live.seller.toLowerCase()
        || (!operator && approved.toLowerCase() !== marketplaceAddress.toLowerCase())) throw new Error("The WETH listing changed. Refresh the NFT and try again.");
      if (balance < live.price) throw new Error("Your Polygon wallet does not have enough WETH for this purchase.");
      if (allowance < live.price) await send({ address: polygonWeth, abi: erc20Abi, functionName: "approve", args: [marketplaceAddress, live.price] }, "Approve WETH purchase amount");
      await send({ address: marketplaceAddress, abi: marketplaceAbi, functionName: "buyTokenItem", args: [nftAddress, parsedTokenId, polygonWeth, live.price] });
    });
    if (ok) refreshTrading();
  }

  async function listForSale(){
    if(!address||!publicClient||!validListPrice||listPending||(listing&&!editingPrice))return;
    const ok=await transaction.run("Listing",async send=>{
      const confirmedMarket = await loadListingMarketplace(marketChainId, legacy);
      if (confirmedMarket.toLowerCase() !== marketplaceAddress.toLowerCase()) throw new Error("Marketplace configuration changed. Reload the NFT before listing.");
      const amount=parseNativeAmount(listPrice);
      const end=deadline(editingPrice?"":expiry,marketVersion);
      if (polygonTokenMarket && !editingPrice) {
        const current = await publicClient.readContract({ address: marketplaceAddress, abi: marketplaceAbi, functionName: "getTokenListing", args: [nftAddress, parsedTokenId] });
        if (current.price > 0n && current.seller.toLowerCase() === address.toLowerCase()) throw new Error("Cancel your existing token-priced listing before creating another.");
      }
      if (payment === "weth") {
        if (legacy || !polygonTokenMarket || editingPrice || !await publicClient.readContract({
          address: marketplaceAddress, abi: marketplaceAbi, functionName: "allowedPaymentTokens", args: [polygonWeth],
        })) throw new Error("WETH listings are unavailable on this marketplace.");
        const state = await inspectListing(publicClient, marketplaceAddress, nftAddress, parsedTokenId, address);
        if (state.needsApproval) await send({ address: nftAddress, abi: erc721Abi, functionName: "setApprovalForAll", args: [marketplaceAddress, true] }, "One-time collection approval");
        if(end) await send({address:marketplaceAddress,abi:marketplaceAbi,functionName:"listTimed",args:[nftAddress,[parsedTokenId],polygonWeth,[amount],end]}, "List WETH with expiry");
        else await send({ address: marketplaceAddress, abi: marketplaceAbi, functionName: "listTokenItem", args: [nftAddress, parsedTokenId, polygonWeth, amount] }, "List NFT in WETH");
        refreshTrading();
        return;
      }
      if(editingPrice&&listing){
        const version = await publicClient.readContract({address: confirmedMarket, abi: marketplaceAbi, functionName: "marketplaceVersion"});
        if(version>=4n){
          await send({address:marketplaceAddress,abi:marketplaceAbi,functionName:"updateListing",args:[nftAddress,parsedTokenId,amount]},"Price update");
          refreshTrading();return;
        }
        await send({address:marketplaceAddress,abi:marketplaceAbi,functionName:"cancelListing",args:[nftAddress,parsedTokenId]},"Cancel previous price");
        void refetchListing();
      }
      const state=await inspectListing(publicClient,marketplaceAddress,nftAddress,parsedTokenId,address);
      if(state.needsApproval)await send({address:nftAddress,abi:erc721Abi,functionName:"setApprovalForAll",args:[marketplaceAddress,true]},"Collection approval");
      const receipt=end ? await send({address:marketplaceAddress,abi:marketplaceAbi,functionName:"listTimed",args:[nftAddress,[parsedTokenId],zeroAddress,[amount],end]}) : await send({address:marketplaceAddress,abi:marketplaceAbi,functionName:"listItem",args:[nftAddress,parsedTokenId,amount]});
      const confirmedListing:Listing={id:`${marketChainId}:${nftAddress.toLowerCase()}:${tokenId}`,chainId:marketChainId,nftAddress,tokenId,seller:address,price:amount.toString(),transactionHash:receipt.transactionHash,updatedBlock:Number(receipt.blockNumber)};
      setIndexer(current=>({configured:true,marketplaceAddress,...current,listings:[confirmedListing,...(current?.listings??[]).filter(item=>item.nftAddress.toLowerCase()!==nftAddress.toLowerCase()||item.tokenId!==tokenId)],activity:current?.activity??[]}));
    });if(ok){setShowListModal(false);setEditingPrice(false);refreshTrading();}
  }

  async function copyContract(){await navigator.clipboard.writeText(contract);setCopied(true);window.setTimeout(()=>setCopied(false),1400);}
  function addToCart(){
    if(!listing)return;
    const key=`hoj-market-cart:${marketChainId}${legacy?":legacy":""}`;
    try{
      const saved=JSON.parse(window.localStorage.getItem(key)??"[]") as unknown;
      const ids=Array.isArray(saved)?saved.filter((id):id is string=>typeof id==="string"):[];
      window.localStorage.setItem(key,JSON.stringify([...new Set([...ids,listing.id])]));
      saveCartPrice(key, listing.id, listing.price);
      window.location.assign("/cart");
    }catch{setStatus("Your browser could not save the cart. Please try Buy now instead.");}
  }

  const editionLow = isEdition && !indexer?.stale
    ? indexer?.listings.reduce<bigint | undefined>((low,row)=>{
        if(row.tokenType!=="ERC-1155" || row.tokenId!==tokenId || row.nftAddress.toLowerCase()!==contract.toLowerCase())return low;
        const price=BigInt(row.price);
        return price>0n && (low===undefined || price<low) ? price : low;
      },undefined) : undefined;
  const sharePrice = isEdition
    ? editionLow ? formatEther(editionLow)+" "+chain.currency : undefined
    : [wethListing && formatEther(wethListing.price)+" WETH",
       listing && listing.tokenType!=="ERC-1155" && formatEther(BigInt(listing.price))+" "+chain.currency]
      .filter(Boolean).join(" · ") || undefined;
  const checkingPrice = valid && marketplaceLive && !sharePrice && (
    marketConfig?.key!==configKey || (!erc721Candidate && !isEdition) ||
    (isEdition ? !indexChecked && !indexer : listingLoading || (marketChainId===137 && (versionLoading || tokenLoading || (!!tokenListing?.price && ownerLoading))))
  );

  const savedAsks=indexer?.lastPrices?.filter(row=>row.nftAddress.toLowerCase()===contract.toLowerCase() && row.tokenId===tokenId &&
    (isEdition || !owner || row.seller.toLowerCase()===owner.toLowerCase()) && !(row.currency==="WETH"?wethListing:listing))??[];
  const offerAction = !legacy && !isOwner && !isEdition && (
    <button className="royal-secondary-action" onClick={()=>{setActiveTab("orders");document.querySelector(".royal-nft-tabs")?.scrollIntoView({behavior:"smooth",block:"start"});}}>Make offer <ArrowUpRight size={15}/></button>
  );

  return <main className="royal-nft-page aura-item-page" id="item-viewer">
    <div className="royal-nft-stage">

    <nav className="royal-nft-nav" aria-label="NFT gallery and actions">
      <div className="royal-nft-gallery-nav">
        {previousItem?<Link href={galleryHref(previousItem.tokenId)} className="royal-nft-gallery-back" aria-label="Previous NFT in this collection" title="Previous NFT"><ArrowLeft size={18}/></Link>:<button type="button" className="royal-nft-gallery-back" aria-label="Previous NFT in this collection" disabled><ArrowLeft size={18}/></button>}
        <div ref={thumbnailStripRef} className="royal-nft-thumbnails" aria-label="Collection NFTs">
          {galleryItems.map(item=>item.tokenId===tokenId?<span key={item.tokenId} className="royal-nft-thumb active" aria-current="page" title={item.name}>{item.imageUrl&&!artFailed?<Image src={item.imageUrl} alt={item.name} fill unoptimized sizes="52px"/>:item.videoUrl?<NftCardVideo src={item.videoUrl} label={item.name}/>:<ImageIcon size={20}/>}</span>:<Link replace prefetch={false} key={item.tokenId} className="royal-nft-thumb" href={galleryHref(item.tokenId)} title={item.name}>{item.imageUrl?<Image src={item.imageUrl} alt={item.name} fill unoptimized sizes="52px"/>:item.videoUrl?<NftCardVideo src={item.videoUrl} label={item.name}/>:<ImageIcon size={20}/>}</Link>)}
          {!galleryItems.length&&<span className="royal-nft-thumb-empty">{!address?"Connect wallet to browse your NFTs":walletCollectionLoading?"Loading your NFTs…":"No NFTs from this collection in your wallet"}</span>}
        </div>
        {nextItem?<Link href={galleryHref(nextItem.tokenId)} className="royal-nft-gallery-next" aria-label="Next NFT in this collection" title="Next NFT"><ArrowRight size={18}/></Link>:<button type="button" className="royal-nft-gallery-next" aria-label="Next NFT in this collection" disabled><ArrowRight size={18}/></button>}
      </div>
      <div className="royal-nft-nav-actions">
        <Link href={returnHref} onNavigate={returnToPrevious} data-aura-back className="royal-nft-gallery-close" aria-label="Close NFT view"><X size={19}/></Link>
      </div>
    </nav>
    <div className="royal-nft-split">
      <div className="royal-nft-media">
        <div className={`royal-nft-art ${(nft?.imageUrl||nft?.videoUrl)&&!artFailed?"":"empty"}`}>
          {nft?.videoUrl&&!artFailed?<video src={nft.videoUrl} poster={nft.imageUrl??undefined} controls playsInline preload="metadata" aria-label={nft.name??`NFT ${displayTokenId}`} style={{width:"100%",height:"100%",objectFit:"contain"}} onError={()=>setArtFailed(true)}/>:nft?.imageUrl&&!artFailed?<Image src={nft.imageUrl} alt={nft.name??`NFT ${displayTokenId}`} fill unoptimized sizes="(max-width: 1100px) 100vw, 56vw" style={{objectFit:"contain"}} onError={()=>setArtFailed(true)}/>:<><ImageIcon size={48}/><span>{error||(nft?"Artwork unavailable from the NFT metadata source.":"Loading verified NFT…")}</span><strong>{displayTokenId}</strong></>}
        </div>
        {artFailed&&chainId===109&&contract.toLowerCase()==="0x007bbf85988caf18cf4222c9214e4fa019b3e002"&&<p className="royal-nft-artwork-warning">The Shib Magazine Covers metadata host is denying public access. Your NFT remains on Shibarium, but its publisher must restore the image source for the original cover to appear.</p>}
      </div>

      <div className="royal-nft-info-scroll" aria-label="NFT information">
      <div className="royal-nft-details">
        <div className="royal-nft-header">
          <h1>{nftDisplayName(nft?.name, nft?.collection, tokenId)}</h1>
          <div className="item-identity">
          <Link className="royal-collection-link" href={`/collection/${marketChainId}/${contract}`}>{nft?.collection??short(contract)} <ArrowUpRight size={14} aria-hidden="true"/></Link>
        <div className="royal-nft-owner">
          <span>{isEdition?"Edition ownership":"Owned by"}</span>
          {isEdition?<span>ERC-1155</span>:owner?<a href={`${chain.explorerUrl}/address/${owner}`} target="_blank" rel="noreferrer">{isOwner?"You":short(owner)} <ExternalLink size={12}/></a>:<span>—</span>}
        </div>

          <div className="item-tools">
        <NftShareCard key={configKey+contract+tokenId}
          title={nftDisplayName(nft?.name,nft?.collection,tokenId)} collection={nft?.collection}
          network={chain.name} token={displayTokenId} legacy={false}
          image={nft?.imageUrl} video={nft?.videoUrl}
          fallback={`/api/nft-image?chainId=${marketChainId}&contract=${contract}&tokenId=${tokenId}`}
          sale={lastSale?.price ? formatEther(BigInt(lastSale.price))+" "+chain.currency : undefined}
          floor={collectionFloor && !indexer?.stale ? collectionFloor+" "+chain.currency : undefined}
          complete={completeFloor}
          listing={sharePrice} checking={checkingPrice} edition={!!isEdition}
        />
        <button className={favorite.favorite?"active":""} onClick={favorite.toggle} aria-label={favorite.favorite?"Remove from favorites":"Add to favorites"} title={favorite.favorite?"Remove from favorites":"Add to favorites"}>
          <Heart size={16} fill={favorite.favorite?"currentColor":"none"}/>
        </button>
          </div>
          </div>
        </div>

        <div className="royal-nft-badges">
          <span className="royal-badge">{isEdition?"ERC-1155":"ERC-721"}</span>
          <span className="royal-badge">{chain.name}</span>
          <span className="royal-badge" title={tokenId}>Token {displayTokenId}</span>
        </div>

        {isEdition&&<div className="royal-nft-edition-supply"><span>EDITIONS MINTED</span><strong>{editionSupply===undefined?"Unavailable":editionSupply.toLocaleString()}</strong></div>}
        <div className="item-trade">
        <div className="royal-nft-market-info">
          <div className="royal-market-stat">
            <span>Last Sale</span>
            <strong>{lastSale?.price?<>{formatEther(BigInt(lastSale.price))} {chain.currency}<UsdEstimate wei={lastSale.price} currency={chain.currency}/></>:"—"}</strong>
          </div>
          <div className="royal-market-stat">
            <span>{completeFloor?"Collection floor":"Observed Listing Low"}</span>
            <strong>{collectionFloor?<>{collectionFloor} {chain.currency}{collectionFloorWei!==null&&<UsdEstimate wei={collectionFloorWei} currency={chain.currency}/>}</>:"—"}</strong>
          </div>
          <div className="royal-market-stat">
            <span>Best offer</span>
            <strong>{bestOffer?formatEther(bestOffer)+" "+chain.currency:"—"}</strong>
          </div>
        </div>

        {!marketplaceLive?<div className="royal-nft-action-section"><div className="royal-not-listed"><span>MARKETPLACE STATUS</span><strong>Coming soon on {chain.name}</strong></div><p>You can view this NFT, but HOJ listing, buying, and offers are not yet available on this network.</p></div>:marketplaceAddress===zeroAddress?<div className="royal-nft-action-section" role="status">{marketConfig?.key===configKey?"Marketplace configuration could not be loaded. Refresh the page to retry.":"Loading marketplace configuration…"}</div>:indexer?.stale&&(isEdition||(!directListing&&!wethListing))?<div className="royal-nft-action-section"><p role="status">{indexer.syncError}</p><button type="button" onClick={refreshTrading}>Refresh live trading</button></div>:legacy && !isEdition ? <div className="royal-nft-action-section">
          <p>Manage open orders on {short(marketplaceAddress)}</p>
          <div className="royal-nft-actions">
            {isSeller && listing && <button disabled={transaction.pending} onClick={cancelListing}>Cancel {formatEther(BigInt(listing.price))} {chain.currency} order</button>}
            {wethListing && address?.toLowerCase()===wethListing.seller.toLowerCase() && <button disabled={listPending} onClick={()=>void tradeWeth(true)}>Cancel {formatEther(wethListing.price)} WETH order</button>}
            <Link href={`/nft/${marketChainId}/${contract}/${tokenId}?from=profile`}>View current listing</Link>
          </div>
        </div>:isEdition?<EditionTrading manageOnly={legacy} chainId={marketChainId} market={marketplaceAddress} nft={nftAddress} tokenId={parsedTokenId} listings={indexer?.listings.filter(item=>item.nftAddress.toLowerCase()===contract.toLowerCase()&&item.tokenId===tokenId)??[]} offers={indexer?.offers?.filter(item=>item.nftAddress.toLowerCase()===contract.toLowerCase()&&item.tokenId===tokenId)??[]} collectionFloorWei={collectionFloorWei} completeFloor={completeFloor} onChanged={refreshTrading}/>:<div className="royal-nft-action-section">
          {wethListing && <div className="royal-current-price">
            <span>WETH LISTING · POLYGON</span>
            <strong>{formatEther(wethListing.price)} <small>WETH</small><UsdEstimate wei={String(wethListing.price)} currency="WETH" /></strong>
              <ExpiryLabel version={marketVersion} chainId={marketChainId} market={marketplaceAddress} nft={nftAddress} id={parsedTokenId} seller={wethListing.seller} kind={1}/>
            <div className="royal-nft-actions">
              {address?.toLowerCase() === wethListing.seller.toLowerCase()
                ? <button type="button" disabled={listPending} onClick={() => void tradeWeth(true)}>Cancel WETH listing</button>
                : address ? <button type="button" disabled={listPending || !wethAllowed || owner?.toLowerCase() !== wethListing.seller.toLowerCase()} onClick={() => void tradeWeth()}>Buy with WETH</button>
                : <ConnectButton.Custom>{({ openConnectModal }) => <button type="button" onClick={openConnectModal}>Connect wallet to buy</button>}</ConnectButton.Custom>}
              {!listing && offerAction}
            </div>
          </div>}
          {listing?<>
            <div className="royal-current-price">
              <span>CURRENT PRICE</span>
              <strong>{formatEther(BigInt(listing.price))} <small>{chain.currency}</small><UsdEstimate wei={listing.price} currency={chain.currency}/></strong>
              <ExpiryLabel version={marketVersion} chainId={marketChainId} market={marketplaceAddress} nft={nftAddress} id={parsedTokenId} seller={listing.seller} kind={0}/>
            </div>
            <p className="hoj-listing-check">
              {listingReadFailed ? "Showing the indexed price. Refresh to recheck on-chain." : listingCheckedAt > 0 ? <>Listing checked <time dateTime={new Date(listingCheckedAt).toISOString()}>{new Date(listingCheckedAt).toLocaleTimeString()}</time>.</> : "Waiting for the live listing check."} Ownership, price, and transfer approval are checked again before purchase.
            </p>
            <details className="item-checkout"><summary>Purchase details</summary><PurchaseSummary network={chain.name} source={legacy?"AURA · "+short(marketplaceAddress):"House of Joshi"} amount={`${formatEther(BigInt(listing.price))} ${chain.currency}`}/></details>
            <div className="royal-nft-actions">
              {isSeller?<><button disabled={transaction.pending||!isOwner} onClick={()=>{setPayment("native");setEditingPrice(true);setListPrice(formatEther(BigInt(listing.price)));setShowListModal(true);}}>Change price</button><button disabled={transaction.pending} onClick={cancelListing}>Cancel listing</button></>:address?<button disabled={transaction.pending||!owner||owner.toLowerCase()!==listing.seller.toLowerCase()} onClick={buy}>Buy now <ShoppingCart size={16}/></button>:<ConnectButton.Custom>{({openConnectModal})=><button onClick={openConnectModal}>Connect wallet to buy <Wallet size={16}/></button>}</ConnectButton.Custom>}
              {!isSeller&&<button className="royal-secondary-action" onClick={addToCart}>Add to cart <ShoppingCart size={15}/></button>}

              {offerAction}
            </div>
          </>:!wethListing&&<>
            <div className="royal-not-listed">
              <span>SALE STATUS</span>
              <strong className="not-listed">{listingLoading||tokenLoading?"Checking listing…":listingReadFailed||tokenFailed?"Could not confirm listing status":"Not listed"}</strong>
            </div>
            {(listingReadFailed||tokenFailed)&&<button type="button" onClick={refreshTrading}>Retry listing check</button>}
            <p>{isOwner?`You own this NFT. Set a price to list it on ${chain.name}.`:address?"Connect the wallet that owns this NFT to list it.":"Connect the owning wallet to list this NFT."}</p>
            <div className="royal-nft-actions">
              {address&&isOwner?<button disabled={listingLoading||transaction.pending} onClick={()=>{
                if(!owner){setStatus("Checking NFT ownership on chain. Please try again shortly.");return;}
                if(!isOwner){setStatus(`Only the owning wallet (${short(owner)}) can list this NFT.`);return;}
                setPayment("native");setEditingPrice(false);setShowListModal(true);
              }}>List for sale <Tag size={16}/></button>:!address?<ConnectButton.Custom>{({openConnectModal})=><button onClick={openConnectModal}>Connect wallet <Wallet size={16}/></button>}</ConnectButton.Custom>:null}
              {offerAction}
              <Link href="/market">Explore listed NFTs <ArrowUpRight size={15}/></Link>
            </div>
          </>}
        </div>}
        </div>
        {savedAsks.length>0 && <div className="royal-nft-accordion-body">
          {savedAsks.map(row=><p key={row.seller+row.currency}>Last listed · {formatEther(BigInt(row.price))} {row.currency??chain.currency}{row.tokenType==="ERC-1155"?" per edition":""}</p>)}
        </div>}
        {valid&&address&&<NftAirdrop
          key={`${marketChainId}:${nftAddress}:${tokenId}:${address}`}
          chainId={marketChainId} collection={nftAddress} tokenId={parsedTokenId}
          edition={isEdition===true} owner={isOwner} onTransferred={refreshTrading}
        />}

      </div>
    <div className="aura-item-insights">

    <section className="royal-nft-tabs">
      <button className={activeTab==="details"?"active":""} onClick={()=>setActiveTab("details")}>
        <Info size={16}/> Details
      </button>
      <button className={activeTab==="orders"?"active":""} onClick={()=>setActiveTab("orders")}>
        <Tag size={16}/> Orders
      </button>
      <button className={activeTab==="activity"?"active":""} onClick={()=>setActiveTab("activity")}>
        <Activity size={16}/> Activity
      </button>
    </section>

    <section className="royal-nft-content">
      {activeTab==="details"&&<>
        <details className="royal-nft-accordion" open>
          <summary><Layers size={17}/><span>Traits</span><small>{nft?.traits?.length??0}</small><ChevronDown size={17}/></summary>
          <div className="royal-nft-accordion-body">{nft?.traits?.length?<><button className="trait-switch" aria-pressed={traitList} onClick={()=>setTraitList(!traitList)}>{traitList?"Grid view":"List view"}</button><div className="royal-traits-grid" data-list={traitList}>{nft.traits.map(trait=><div key={`${trait.type}:${trait.value}`} className="royal-trait-card"><small>{trait.type}</small><strong>{trait.value}</strong></div>)}</div></>:<p>No traits were supplied in this NFT&apos;s metadata.</p>}</div>
        </details>
        <details className="royal-nft-accordion">
          <summary><History size={17}/><span>Price history</span><ChevronDown size={17}/></summary>
          <div className="royal-nft-accordion-body"><NftPriceHistory chainId={marketChainId} contract={contract} tokenId={tokenId} currency={chain.currency} refreshKey={historyRefreshKey} legacy={legacy}/></div>
        </details>
        <details className="royal-nft-accordion">
          <summary><Info size={17}/><span>About</span><ChevronDown size={17}/></summary>
          <div className="royal-nft-accordion-body"><p>This NFT is part of the {nft?.collection??short(contract)} collection on {chain.name}.</p><p>{nft?.description??"No description available."}</p></div>
        </details>
        <details className="royal-nft-accordion">
          <summary><ShieldCheck size={17}/><span>Blockchain details</span><ChevronDown size={17}/></summary>
          <div className="royal-nft-accordion-body">
          <dl className="royal-blockchain-details">
            <div><dt>Contract</dt><dd><button onClick={copyContract}>{short(contract)} {copied?<Check size={13}/>:<Copy size={13}/>}</button></dd></div>
            <div><dt>Token ID</dt><dd><button type="button" title={tokenId} aria-label="Copy full token ID" onClick={async()=>{await navigator.clipboard.writeText(tokenId);setStatus("Token ID copied.");}}>{tokenId.length>24?`${tokenId.slice(0,12)}…${tokenId.slice(-8)}`:tokenId} <Copy size={13}/></button></dd></div>
            <div><dt>Token standard</dt><dd>{isEdition?"ERC-1155":"ERC-721"}</dd></div>
            <div><dt>Network</dt><dd>{chain.name}</dd></div>
          </dl>
        <div className="royal-nft-media-info">
          <ShieldCheck size={16}/>
          <span>Metadata and ownership are read from the {chain.name} network.</span>
          <button onClick={refreshMetadata} disabled={refreshing}>
            <RefreshCw size={14} className={refreshing?"spinning":undefined}/>
            {refreshing?"Refreshing…":"Refresh metadata"}
          </button>
        </div>
        {valid && <NftReportLink chainId={marketChainId} contract={contract} tokenId={tokenId} />}
          <div className="royal-detail-links">
            <a href={tokenUrl(marketChainId,contract,tokenId)} target="_blank" rel="noreferrer">View on explorer <ExternalLink size={13}/></a>
            {nft?.externalUrl&&<a href={nft.externalUrl} target="_blank" rel="noreferrer">Collection website <ExternalLink size={13}/></a>}
          </div>
          </div>
        </details>
      </>}

      {activeTab==="orders"&&<>
        {!isEdition&&<OffersPanel nftAddress={contract} tokenId={tokenId} chainId={marketChainId} isOwner={isOwner} ownerAddress={owner} onChanged={refreshTrading} legacy={legacy} />}
        <div className="royal-nft-panel">
          <header><Tag size={16}/><span>Orders & activity</span><small>{activity.length}</small></header>
          {activity.length?<div className="royal-activity-list">
            {activity.map(item=><a key={item.id} href={transactionUrl(item.chainId,item.transactionHash)} target="_blank" rel="noreferrer">
              <span className="royal-activity-type">{item.eventType}</span>
              <span className="royal-activity-price">{item.price?`${formatEther(BigInt(item.price))} ${chain.currency}`:"—"}</span>
              <small>Block {item.blockNumber}</small>
              <ExternalLink size={12}/>
            </a>)}
          </div>:<p>No marketplace activity has been confirmed for this NFT.</p>}
        </div>

      </>}

      {activeTab==="activity"&&<>
        <div className="royal-nft-panel">
          <header><Activity size={16}/><span>Activity</span><small>{activity.length}</small></header>
          {activity.length?<div className="royal-activity-timeline">
            <div className="event-filters">{["",...new Set(activity.map(row=>row.eventType))].map(kind=><button key={kind} aria-pressed={kind===eventFilter} onClick={()=>setEventFilter(kind)}>{kind.replaceAll("_"," ")||"All"}</button>)}</div>
            {activity.filter(item=>!eventFilter||item.eventType===eventFilter).map(item=><div key={item.id} className="royal-activity-item">
              <div className="royal-activity-icon">
                {(["sold","offer_accepted"].includes(item.eventType))&&<TrendingUp size={16}/>}
                {item.eventType==="listed"&&<Tag size={16}/>}
                {item.eventType==="canceled"&&<RefreshCw size={16}/>}
              </div>
              <div className="royal-activity-content">
                <span className="royal-activity-type">{item.eventType.toUpperCase()}</span>
                <p>{item.price?`${formatEther(BigInt(item.price))} ${chain.currency}`:"—"}</p>
              </div>
              <div className="royal-activity-time">
                <small>Block {item.blockNumber}</small>
              </div>
            </div>)}
          </div>:<p>No activity recorded for this NFT.</p>}
        </div>
      </>}

    </section>

    {activeTab==="details"&&<details className="royal-nft-more-from-collection royal-nft-accordion">
      <summary><ImageIcon size={17}/><span>More from this collection</span><small>{Math.min(relatedItems.length,6)}</small><ChevronDown size={17}/></summary>
      <div className="royal-collection-grid">
        {relatedItems.slice(0,6).map(item=>(
          <Link replace prefetch={false} key={item.tokenId} href={galleryHref(item.tokenId)} className="royal-collection-item">
            <div className="royal-collection-item-art">
              {item.imageUrl?<Image src={item.imageUrl} alt={item.name} fill unoptimized sizes="140px"/>:item.videoUrl?<NftCardVideo src={item.videoUrl} label={item.name} style={{width:"100%",height:"100%",objectFit:"cover"}}/>:<ImageIcon size={20}/>}
            </div>
            <div className="royal-collection-item-info">
              <small>{item.name}</small>
              <strong>{walletCollectionItems.some(w=>w.tokenId===item.tokenId)?"In your wallet":"View NFT"}</strong>
            </div>
          </Link>
        ))}
        {relatedItems.length===0&&!walletCollectionMessage&&<p>{walletCollectionLoading?"Loading your wallet NFTs…":"No other NFTs from this collection are in your wallet."}</p>}
        {walletCollectionMessage&&<p>{walletCollectionMessage}</p>}
      </div>
    </details>}
    </div>
    </div>
    </div>
    </div>

    {/* List for Sale Modal */}
    {showListModal&&<div className="royal-modal-overlay royal-listing-overlay" onClick={()=>{if(!listPending)setShowListModal(false);}}>
      <div className="royal-modal royal-listing-modal" role="dialog" aria-modal="true" aria-labelledby="nft-listing-heading" onClick={e=>e.stopPropagation()}>
        <header>
          <h2 id="nft-listing-heading">{editingPrice?"Change listing price":"Create listing"}</h2>
          <button onClick={()=>setShowListModal(false)} disabled={listPending} aria-label="Close listing dialog"><X size={18} aria-hidden="true"/></button>
        </header>
        <div className="royal-modal-content">
          {/* NFT Information */}
          <div className="royal-listing-nft-info">
            <div className="royal-listing-nft-art">
              {nft?.imageUrl?<div className="royal-listing-nft-image" style={{backgroundImage:`url(${nft.imageUrl})`}}/>:<div className="royal-listing-nft-placeholder"><ImageIcon size={48}/></div>}
            </div>
            <div className="royal-listing-nft-details">
              <h3>{nft?.name?.trim() || nft?.collection?.trim() || "NFT"}</h3>
              <p><span title={`Token #${tokenId}`}>Token {displayTokenId}</span> · {chain.name}</p>
            </div>
          </div>

          {/* Pricing Options */}
          <div className="royal-listing-section">
            <h4>Pricing</h4>
            {!editingPrice && savedAsks.filter(row=>row.seller.toLowerCase()===address?.toLowerCase() &&
              (row.currency??chain.currency)===listingCurrency).map(row=>
              <button type="button" key={row.currency??"native"} onClick={()=>setListPrice(formatEther(BigInt(row.price)))}>
                Use last price · {formatEther(BigInt(row.price))} {listingCurrency}
              </button>)}

            {payment === "native" && <div className="royal-fee-info" role="status">
              <div className="royal-fee-row"><span>{completeFloor?"Current marketplace floor":"Observed listing low"}</span><strong>{collectionFloor?`${collectionFloor} ${chain.currency}`:completeFloor?"No active listings":"Unavailable"}</strong></div>
              {floorDifference!==null&&<div className={`royal-fee-row${floorDifference<0?" listing-below-floor-text":""}`}><span>Your price vs. floor</span><strong>{floorDifference===0?"At floor":`${Math.abs(floorDifference).toFixed(1)}% ${floorDifference>0?"above":"below"}`}</strong></div>}
            </div>}
            {floorDifference!==null&&floorDifference<0&&<p className="listing-below-floor-alert" role="alert">Your price is below the {completeFloor?"current marketplace floor":"lowest listing currently observed"} of {collectionFloor} {chain.currency}. Review it before listing.</p>}
            {payment==="native"&&indexer&&!completeFloor&&collectionFloorWei!==null&&<p className="royal-listing-note">The indexer has not verified the full listing history on {chain.name}; this is the lowest listing currently observed.</p>}
            {!editingPrice && <ExpiryField market={marketplaceAddress} chainId={marketChainId} value={expiry} change={setExpiry}/>}
            <div className="royal-pricing-options">
              {!legacy && !editingPrice && wethAllowed === true && polygonTokenMarket && <div className="royal-pricing-option">
                <label htmlFor="listing-payment-currency">Payment currency</label>
                <select id="listing-payment-currency" className="royal-price-input" value={payment} disabled={listPending} onChange={event => {
                  setPayment(event.target.value === "weth" ? "weth" : "native");
                  setListPrice("");
                }}>
                  <option value="native">POL</option>
                  <option value="weth">WETH</option>
                </select>
              </div>}

              <div className="royal-pricing-option">
                <label htmlFor="nft-listing-price">Price ({listingCurrency})</label>
                <input
                  id="nft-listing-price"
                  type="text"
                  inputMode="decimal"
                  placeholder="0.0"
                  value={listPrice}
                  onChange={e=>setListPrice(e.target.value)}
                  className="royal-price-input"
                  aria-label={`Listing price in ${listingCurrency}`}
                />
              </div>
            </div>
          </div>

          <div className="royal-listing-section">
            <h4>Fees</h4>
            <div className="royal-fee-info">
              <div className="royal-fee-row">
                <span>Listing price</span>
                <strong>{validListPrice?`${listPrice} ${listingCurrency}`:"—"}</strong>
              </div>
              <div className="royal-fee-row">
                <span>Marketplace fee on sale</span>
                <strong>2%</strong>
              </div>
              <div className="royal-fee-row royal-fee-total">
                <span>Estimated proceeds before creator royalties</span>
                <strong>{validListPrice?formatEther(estimatedProceeds):"—"} {listingCurrency}</strong>
              </div>
            </div>
          </div>
          <p className="royal-listing-note">Listing remains active until it sells or you cancel it. Creator royalties, if supported by the NFT contract, are deducted when it sells.</p>
          {editingPrice&&(!marketVersion||marketVersion<4n)&&<p className="royal-listing-note">This marketplace changes prices in two transactions: cancel the current listing, then list at the new price. If the second step is rejected, the NFT remains unlisted.</p>}

          <TransactionStatus transaction={transaction}/>
        </div>
        <footer className="royal-modal-actions">
          <button onClick={()=>setShowListModal(false)} disabled={listPending}>Cancel</button>
          <button className="royal-primary" onClick={listForSale} disabled={!validListPrice||listPending}>{listPending?"Confirming…":"Approve & list"}</button>
        </footer>
      </div>
    </div>}

    {!showListModal&&<TransactionStatus transaction={transaction}/>}
    {status&&<div className="royal-toast" role="status"><ShieldCheck size={18}/><span>{status}</span><button onClick={()=>setStatus("")} aria-label="Dismiss">×</button></div>}
  </main>;
}
