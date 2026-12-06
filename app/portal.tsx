"use client";

import { nftDisplayName } from "@/lib/nft-display-name";
import { loadCardMetadata, useCardMetadata } from "./components/nft-card-metadata";

import { fetchCartListings, parseCartId } from "@/lib/cart-listings";
import { saveCartPrice, savedCartPrice } from "@/lib/cart-price";

import { saveMarketSearch } from "./components/saved-market-searches";
import { checkNftPurchase } from "@/lib/check-nft-purchase";

import { marketPriceBounds } from "@/lib/market-browse";
import { PurchaseSummary } from "@/app/components/purchase-summary";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { ArrowLeft, ArrowUpRight, ChevronDown, ExternalLink, Grid2X2, Heart, List, Search, ShieldCheck, ShoppingCart, SlidersHorizontal, Trash2, Wallet, X } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatEther, zeroAddress } from "viem";
import { useAccount, useChainId, usePublicClient, useReadContract } from "wagmi";
import { getMarketplaceChain, marketplaceChains, isMarketplaceChainId, tokenUrl, transactionUrl, type MarketplaceChainId } from "@/lib/marketplace-chains";
import { marketplaceAbi as abi, parseNativeAmount } from "@/lib/marketplace-abi";
import { TransactionStatus, useMarketplaceTransaction } from "./components/use-marketplace-transaction";
import { favoriteId, useFavorite } from "./favorites";
import { MARKETPLACE_REFRESH_INTERVAL, onMarketplaceUpdate } from "@/lib/marketplace-refresh";
import { notifyNFTPurchased } from "@/lib/notifications";
import { NftCardVideo } from "./components/nft-card-video";
import { UsdEstimate } from "./components/usd-estimate";

type View = "market" | "activity" | "account" | "protocol";
type Listing = { legacy?:boolean; id:string; chainId:MarketplaceChainId; nftAddress:`0x${string}`; tokenId:string; seller:`0x${string}`; price:string; transactionHash:`0x${string}`; updatedBlock:number; tokenType?:"ERC-721"|"ERC-1155"; quantity?:string };
type Activity = { id:string; chainId:MarketplaceChainId; eventType:string; nftAddress:`0x${string}`|null; tokenId:string|null; seller:`0x${string}`|null; buyer:`0x${string}`|null; price:string|null; marketplaceFee?:string|null; royaltyAmount?:string|null; transactionHash:`0x${string}`; blockNumber:number };
type CollectionSummary = { chainId:MarketplaceChainId; nftAddress:string; floorPrice:string; listingCount:number; latestBlock:number; sampleTokenId:string };
type IndexerData = { stale?:boolean; chainId:MarketplaceChainId; chain:string; currency:string; explorerUrl:string; configured:boolean; marketplaceAddress?:`0x${string}`; legacyMarketplaceAddress?:`0x${string}`|null; listings:Listing[]; collections?:CollectionSummary[]; activity:Activity[]; sync?:{caughtUp:boolean}|null; syncError?:string|null };
type WalletNft = { contractAddress:string; tokenId:string; tokenType?:string; quantity?:string; name:string|null; collection:string|null; imageUrl:string|null; videoUrl?:string|null; description:string|null; externalUrl:string|null; traits:Array<{type:string;value:string}> };


function short(value:string) { return `${value.slice(0,6)}…${value.slice(-4)}`; }

function removePurchasedFromCart(chainId:MarketplaceChainId, purchasedIds:string[],legacy=false) {
  try {
    const key=`hoj-market-cart:${chainId}${legacy?":legacy":""}`;
    const stored=JSON.parse(window.localStorage.getItem(key)??"[]") as unknown;
    if(!Array.isArray(stored))return;
    window.localStorage.setItem(key,JSON.stringify(stored.filter(id=>typeof id==="string"&&!purchasedIds.includes(id))));
    window.dispatchEvent(new Event("hoj-cart-updated"));
  }catch{/* A completed purchase must not fail because browser storage is unavailable. */}
}

function useIndexer(chainId:MarketplaceChainId,legacy=false,cartOnly=false) {
  const chain=getMarketplaceChain(chainId);
  const fallback=useMemo<IndexerData>(()=>({chainId,chain:chain.name,currency:chain.currency,explorerUrl:chain.explorerUrl,configured:chain.marketplaceStatus==="live",marketplaceAddress:legacy?undefined:chain.marketplaceAddress||undefined,listings:[],activity:[]}),[chainId,chain,legacy]);
  const [data,setData] = useState<IndexerData>(fallback);
  const [loading,setLoading] = useState(true);
  const pendingChains=useRef(new Set<number>());
  const queuedChains=useRef(new Set<number>());
  const selectedChain=useRef(chainId);
  selectedChain.current=chainId;
  const refresh=useCallback(async function refresh(force=false) {
    if(pendingChains.current.has(chainId)){if(force)queuedChains.current.add(chainId);return;}
    pendingChains.current.add(chainId);
    try {
      if (cartOnly) {
        const key = `hoj-market-cart:${chainId}${legacy ? ":legacy" : ""}`;
        const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
        const ids = Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string" && parseCartId(id, chainId) !== null) : [];
        const result = await fetchCartListings(chainId, legacy, ids);
        if(selectedChain.current===chainId)setData({
          ...fallback, configured: result.configured, marketplaceAddress: result.marketplaceAddress,
          listings: result.listings.map(item => ({ ...item, chainId })), sync: { caughtUp: true },
        });
      } else {
        const response=await fetch(`/api/indexer?chainId=${chainId}${legacy?"&legacy=1":""}`);
        const body=await response.json() as IndexerData;
        if(!response.ok)throw new Error(body.syncError??"Listings could not be loaded. Please retry.");
        if(selectedChain.current===chainId)setData(body);
      }
    }
    catch(error){if(selectedChain.current===chainId)setData(current=>({...(current.chainId===chainId&&current.configured?current:fallback),syncError:error instanceof Error?error.message:"Indexer temporarily unavailable"}));}
    finally { pendingChains.current.delete(chainId); if(selectedChain.current===chainId)setLoading(false); if(queuedChains.current.delete(chainId))void refresh(); }
  },[chainId,fallback,legacy,cartOnly]);
  useEffect(()=>{
    void refresh();
    const timer=window.setInterval(()=>{if(!document.hidden)void refresh();},MARKETPLACE_REFRESH_INTERVAL);
    const onFocus=()=>{if(!document.hidden)void refresh(true);};
    window.addEventListener("focus",onFocus);
    const unsubscribe=onMarketplaceUpdate(updatedChain=>{if(updatedChain===chainId)void refresh(true);});
    return()=>{window.clearInterval(timer);window.removeEventListener("focus",onFocus);unsubscribe();};
  },[chainId,refresh]);
  const current=data.chainId===chainId?data:fallback;
  return { data:current, loading:loading||data.chainId!==chainId, refresh };
}

function useWalletNfts(address:string|undefined,chainId:MarketplaceChainId) {
  const [nfts,setNfts]=useState<WalletNft[]>([]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    void (async()=>{
      await Promise.resolve();
      if(!active)return;
      if(!address){setNfts([]);setLoading(false);setError("");return;}
      setLoading(true);setError("");
      try{const response=await fetch(`/api/wallet-nfts?owner=${encodeURIComponent(address)}&chainId=${chainId}`,{cache:"no-store"});const body=await response.json() as {nfts?:WalletNft[];error?:string};if(!response.ok)throw new Error(body.error??"Could not load wallet NFTs.");if(active)setNfts(body.nfts??[]);}
      catch(e){if(active)setError(e instanceof Error?e.message:"Could not load wallet NFTs.");}
      finally{if(active)setLoading(false);}
    })();
    return()=>{active=false;};
  },[address,chainId]);
  return {nfts,loading,error};
}


export function Portal({ view,legacy=false,cartOnly=false,initialChainId }: { view:View;legacy?:boolean;cartOnly?:boolean;initialChainId?:number }) {
  const walletChainId=useChainId();
  const [selectedChainId,setSelectedChainId]=useState<MarketplaceChainId>(isMarketplaceChainId(initialChainId ?? 0) ? initialChainId as MarketplaceChainId : view==="market"?137:isMarketplaceChainId(walletChainId)?walletChainId:109);
  useEffect(()=>{const requested=Number(new URLSearchParams(window.location.search).get("chainId"));if(isMarketplaceChainId(requested))queueMicrotask(()=>setSelectedChainId(requested));},[]);
  const selectedChain=getMarketplaceChain(selectedChainId);
  const { data,loading,refresh }=useIndexer(selectedChainId,legacy,cartOnly);
  const { address }=useAccount();
  const walletNfts=useWalletNfts(view === "account" ? address : undefined,selectedChainId);
  const transaction=useMarketplaceTransaction(selectedChainId);
  const publicClient=usePublicClient({chainId:selectedChainId});
  const addressForRead=data.marketplaceAddress ?? zeroAddress;
  const { data:proceeds, refetch:refetchProceeds }=useReadContract({ address:addressForRead, abi, functionName:"getProceeds", args:[address ?? zeroAddress], chainId:selectedChainId, query:{enabled:!!address && !!data.marketplaceAddress} });
  const { data:marketplaceVersion }=useReadContract({address:addressForRead,abi,functionName:"marketplaceVersion",chainId:selectedChainId,query:{enabled:!!data.marketplaceAddress}});
  const advancedMarketplace=marketplaceVersion!==undefined&&marketplaceVersion>=2n;

  async function buy(item:Listing){
    if(!data.marketplaceAddress||!publicClient)return;
    const ok=await transaction.run("Purchase",async send=>{
      if(item.chainId!==selectedChainId)throw new Error("Select the NFT's network before buying.");
      if(item.tokenType==="ERC-1155")throw new Error("Open this NFT to choose an edition quantity.");
      await checkNftPurchase(publicClient, data.marketplaceAddress!, item);
      const receipt=await send({address:data.marketplaceAddress!,abi,functionName:"buyItem",args:[item.nftAddress,BigInt(item.tokenId)],value:BigInt(item.price)});
      if(address)notifyNFTPurchased(address,`Token #${item.tokenId}`,formatEther(BigInt(item.price)),data.currency,selectedChainId,receipt.transactionHash,item.nftAddress,item.tokenId);
    });if(ok){removePurchasedFromCart(selectedChainId,[item.id],legacy);void refresh();}
  }
  async function batchBuy(items:Listing[]){
    if(!data.marketplaceAddress||!publicClient||!advancedMarketplace||!items.length)return;
    const ok=await transaction.run("Batch purchase",async send=>{
      if(items.some(item=>item.chainId!==selectedChainId||item.tokenType==="ERC-1155"))throw new Error("A checkout must contain NFTs from one network.");
      for(const item of items)await checkNftPurchase(publicClient, data.marketplaceAddress!, item);
      const receipt=await send({address:data.marketplaceAddress!,abi,functionName:"batchBuy",args:[items.map(item=>item.nftAddress),items.map(item=>BigInt(item.tokenId))],value:items.reduce((sum,item)=>sum+BigInt(item.price),0n)});
      if(address)for(const item of items)notifyNFTPurchased(address,`Token #${item.tokenId}`,formatEther(BigInt(item.price)),data.currency,selectedChainId,receipt.transactionHash,item.nftAddress,item.tokenId);
    });if(ok){removePurchasedFromCart(selectedChainId,items.map(item=>item.id),legacy);void refresh();}
  }
  async function makeOffer(item:Listing,amount:string){
    if(!data.marketplaceAddress||!advancedMarketplace||!publicClient)return;
    await transaction.run("Offer",async send=>{
      if(item.chainId!==selectedChainId)throw new Error("Select the NFT's network before making an offer.");
      if(item.tokenType==="ERC-1155")throw new Error("Edition offers are not supported by this marketplace.");
      const block=await publicClient.getBlock();
      await send({address:data.marketplaceAddress!,abi,functionName:"makeOffer",args:[item.nftAddress,BigInt(item.tokenId),block.timestamp+604800n],value:parseNativeAmount(amount)});
    });
  }
  async function cancel(item:Listing){
    if(!data.marketplaceAddress)return;
    const ok=await transaction.run("Listing cancellation",async send=>{
      if(item.chainId!==selectedChainId)throw new Error("Select the NFT's network before canceling.");
      await send({address:data.marketplaceAddress!,abi,functionName:item.tokenType==="ERC-1155"?"cancelEdition":"cancelListing",args:[item.nftAddress,BigInt(item.tokenId)]});
    });if(ok)void refresh();
  }
  async function withdraw(){
    if(!data.marketplaceAddress)return;
    const ok=await transaction.run("Withdrawal",async send=>{await send({address:data.marketplaceAddress!,abi,functionName:"withdrawProceeds"});});
    if(ok)void refetchProceeds();
  }

  const mine=useMemo(()=>data.listings.filter(x=>address&&x.seller.toLowerCase()===address.toLowerCase()),[data.listings,address]);
  const labels:Record<View,[string,string,string]>= { market:["HOUSE OF JOSHI","Market",`Browse verified marketplace listings on ${selectedChain.name}.`], activity:["03 / ACTIVITY","Recent activity",`Listings, sales, cancellations, and withdrawals on ${selectedChain.name}.`], account:["04 / PROFILE","Your NFT profile",`View the NFTs held by your connected wallet, manage listings, and withdraw ${selectedChain.currency} earnings.`], protocol:["05 / HOW IT WORKS","How it works","Understand ownership, fees, royalties, and settlement before you trade."] };
  const [section,title,description]=labels[view];

  return <main className={`royal-portal-page royal-portal-${view}`}>
    {view!=="market"&&<section className="royal-portal-hero"><label>Browse network <select value={selectedChainId} disabled={transaction.pending} onChange={event=>setSelectedChainId(Number(event.target.value) as MarketplaceChainId)}>{Object.values(marketplaceChains).map(network=><option key={network.id} value={network.id}>{network.name} · {network.currency}</option>)}</select></label><Link href="/" className="royal-back-link"><ArrowLeft size={14}/> House of Joshi</Link><span className="royal-section-no">{section}</span><h1>{title}</h1><p>{description}</p></section>}
    {data.syncError&&<p className="royal-index-warning" role="status">{data.syncError}</p>}
    <fieldset className="royal-transaction-fields royal-portal-content" disabled={transaction.pending||data.stale}>
      {view==="market"&&cartOnly&&<Link className="royal-view-all" href="/cart">← Back to cart</Link>}
      {view==="market"&&<MarketView key={selectedChainId} onNetworkChange={chainId=>{if(chainId!=="all")setSelectedChainId(chainId);}} data={data} loading={loading} account={address} advancedMarketplace={advancedMarketplace} legacy={legacy} onBuy={buy} onBatchBuy={batchBuy} onOffer={makeOffer} onCancel={cancel} onRetry={()=>void refresh(true)}/>}
      {view==="activity"&&<ActivityView items={data.activity} loading={loading}/>}
      {view==="account"&&<AccountView connected={!!address} configured={!!data.marketplaceAddress} listings={mine} activity={data.activity} account={address} proceeds={proceeds ?? 0n} onCancel={cancel} onWithdraw={withdraw} currency={selectedChain.currency} walletNfts={walletNfts} chainId={selectedChainId} legacy={legacy}/>}
      {view==="protocol"&&<ProtocolView/>}
    </fieldset>
    <TransactionStatus transaction={transaction}/>
  </main>;
}

function listingKey(item:Listing) { return `${item.chainId}:${item.nftAddress.toLowerCase()}:${item.tokenId}`; }
function useBrowseMetadata(items: Listing[], searching: boolean) {
  const [metadata, setMetadata] = useState<Record<string, Awaited<ReturnType<typeof loadCardMetadata>>>>({});
  const [indexing, setIndexing] = useState(false);
  useEffect(() => {
    if (!searching || !items.length) return;
    let active = true;
    let cursor = 0;
    setIndexing(true);
    async function worker() {
      while (active && cursor < items.length) {
        const item = items[cursor++];
        const value = await loadCardMetadata(item);
        if (active && value) setMetadata(current => ({ ...current, [listingKey(item)]: value }));
      }
    }
    void Promise.all(Array.from({ length: 4 }, worker)).then(() => { if (active) setIndexing(false); });
    return () => { active = false; };
  }, [items, searching]);
  const remember = useCallback((key: string, value: NonNullable<Awaited<ReturnType<typeof loadCardMetadata>>>) => {
    setMetadata(current => current[key] === value ? current : { ...current, [key]: value });
  }, []);
  return { metadata, remember, indexing: searching && indexing };
}

export function MarketView({data,loading,account,advancedMarketplace,legacy,onBuy,onBatchBuy,onOffer,onCancel,onRetry,onNetworkChange,combined=false}:{combined?:boolean;onNetworkChange?:(chainId:MarketplaceChainId | "all")=>void;data:IndexerData;loading:boolean;account?:`0x${string}`;advancedMarketplace:boolean;legacy:boolean;onBuy:(x:Listing)=>void;onBatchBuy:(items:Listing[])=>void;onOffer:(item:Listing,amount:string)=>void;onCancel:(x:Listing)=>void;onRetry?:()=>void}){
  const [saveSearchStatus, setSaveSearchStatus] = useState("");
  const[collection,setCollection]=useState("all");
  const[search,setSearch]=useState("");
  const[sort,setSort]=useState<"newest"|"low"|"high">("newest");
  const[filtersOpen,setFiltersOpen]=useState(true);
  const[layout,setLayout]=useState<"grid"|"list">("grid");
  useEffect(()=>{
    if(!filtersOpen||window.innerWidth>700)return;
    const previous=document.body.style.overflow;document.body.style.overflow="hidden";
    const close=(event:KeyboardEvent)=>{if(event.key==="Escape")setFiltersOpen(false);};
    window.addEventListener("keydown",close);
    return()=>{document.body.style.overflow=previous;window.removeEventListener("keydown",close);};
  },[filtersOpen]);
  const[minPrice,setMinPrice]=useState("");
  const[maxPrice,setMaxPrice]=useState("");
  const draftBounds=marketPriceBounds(minPrice,maxPrice);
  const [bounds,setBounds]=useState(()=>marketPriceBounds("",""));
  function clearFilters(){setSearch("");setCollectionSearch("");setCollection("all");setMinPrice("");setMaxPrice("");setBounds(marketPriceBounds("",""));}
  const[cartIds,setCartIds]=useState<string[]>([]);
  const [combinedCart,setCombinedCart]=useState<Record<string,string[]>>({});
  const[cartOpen,setCartOpen]=useState(false);
  const [visibleCount,setVisibleCount]=useState(24);
  const allNetworks=combined&&data.chain==="All networks";
  const [collectionSearch,setCollectionSearch]=useState("");
  const {metadata,remember,indexing}=useBrowseMetadata(data.listings, Boolean(search.trim() || collectionSearch.trim()));
  const scrollRestored=useRef(false);
  useEffect(()=>{
    if(loading||!data.listings.length||scrollRestored.current)return;
    scrollRestored.current=true;
    let frame=0;
    try{const y=Number(sessionStorage.getItem("aura-market-scroll")??0);frame=requestAnimationFrame(()=>window.scrollTo({top:y,behavior:"instant"}));}catch{}
    return()=>cancelAnimationFrame(frame);
  },[loading,data.listings.length]);
  useEffect(()=>{
    const save=()=>{try{sessionStorage.setItem("aura-market-scroll",String(window.scrollY));}catch{}};
    window.addEventListener("pagehide",save);document.addEventListener("click",save);
    return()=>{window.removeEventListener("pagehide",save);document.removeEventListener("click",save);};
  },[]);
  const moreRef=useRef<HTMLDivElement>(null);
  const [restored,setRestored]=useState(false);
  useEffect(()=>{
    try{const saved=JSON.parse(sessionStorage.getItem(`aura-browse:${data.chainId}`)??"null");
      if(saved){setSearch(typeof saved.search==="string"?saved.search:"");setCollection(typeof saved.collection==="string"?saved.collection:"all");setLayout(saved.layout==="list"?"list":"grid");setVisibleCount(Math.max(24,Number(saved.visibleCount)||24));setSort(["newest","low","high"].includes(saved.sort)?saved.sort:"newest");setMinPrice(typeof saved.minPrice==="string"?saved.minPrice:"");setMaxPrice(typeof saved.maxPrice==="string"?saved.maxPrice:"");setBounds(marketPriceBounds(saved.minPrice??"",saved.maxPrice??""));}
    }catch{/* Browsing works without storage. */}
    const query = new URLSearchParams(window.location.search);
    if (query.has("savedSearch")) {
      const min = query.get("min") ?? "";
      const max = query.get("max") ?? "";
      setSearch(query.get("q") ?? "");
      const savedSort = query.get("sort");
      setSort(savedSort === "low" || savedSort === "high" ? savedSort : "newest");
      setCollection(query.get("collection") ?? "all");
      setMinPrice(min);
      setMaxPrice(max);
      setBounds(marketPriceBounds(min, max));
    }
    setFiltersOpen(window.innerWidth>700); setRestored(true);
  },[data.chainId]);
  useEffect(()=>{if(restored)try{sessionStorage.setItem(`aura-browse:${data.chainId}`,JSON.stringify({search,collection,layout,visibleCount,sort,minPrice,maxPrice}));}catch{}},[restored,data.chainId,search,collection,layout,visibleCount,sort,minPrice,maxPrice]);
  useEffect(()=>{
    try{
      const stored=JSON.parse(window.localStorage.getItem(`hoj-market-cart:${data.chainId}${legacy?":legacy":""}`)??"[]") as unknown;
      queueMicrotask(()=>{setCartIds(Array.isArray(stored)?stored.filter((id):id is string=>typeof id==="string"):[]);setCartOpen(new URLSearchParams(window.location.search).get("cart")==="1");});
    }catch{queueMicrotask(()=>setCartIds([]));}
  },[data.chainId,legacy]);
  useEffect(()=>{
    const update=()=>{
      try { const stored=JSON.parse(window.localStorage.getItem(`hoj-market-cart:${data.chainId}${legacy?":legacy":""}`)??"[]") as unknown;setCartIds(Array.isArray(stored)?stored.filter((id):id is string=>typeof id==="string"):[]); }
      catch { setCartIds([]); }
    };
    window.addEventListener("hoj-cart-updated",update);
    return()=>window.removeEventListener("hoj-cart-updated",update);
  },[data.chainId,legacy]);
  useEffect(()=>{
    if(!combined)return;
    function update(){
      const saved:Record<string,string[]>={};
      for(const network of Object.values(marketplaceChains)){
        for(const suffix of ["",":legacy"]){
          const key=`hoj-market-cart:${network.id}${suffix}`;
          try{
            const value=JSON.parse(localStorage.getItem(key)??"[]") as unknown;
            if(Array.isArray(value))saved[key]=value.filter((id):id is string=>typeof id==="string");
          }catch{/* Ignore invalid saved data for this marketplace. */}
        }
      }
      setCombinedCart(saved);
    }
    queueMicrotask(update);
    window.addEventListener("hoj-cart-updated",update);
    return ()=>window.removeEventListener("hoj-cart-updated",update);
  },[combined]);
  function combinedCartKey(item:Listing){
    return `hoj-market-cart:${item.chainId}${item.legacy?":legacy":""}`;
  }
  function toggleCombinedCart(item:Listing){
    const key=combinedCartKey(item);
    const ids=combinedCart[key]??[];
    const next=ids.includes(item.id)?ids.filter(id=>id!==item.id):[...ids,item.id];
    try{
      saveCartPrice(key, item.id, next.includes(item.id) ? item.price : null);
      localStorage.setItem(key,JSON.stringify(next));
      window.dispatchEvent(new Event("hoj-cart-updated"));
    }catch{/* The existing cart is kept when storage is unavailable. */}
  }
  const collections=[...new Set(data.listings.map(item=>item.nftAddress.toLowerCase()))];
  function collectionName(address: string) {
    const sample = data.listings.find(item =>
      item.nftAddress.toLowerCase() === address && metadata[listingKey(item)]?.collection
    );
    return (sample && metadata[listingKey(sample)]?.collection) || short(address);
  }
  const query=search.trim().toLowerCase();
  const filtered=data.listings.filter(item=>{
    if((collection!=="all"&&item.nftAddress.toLowerCase()!==collection)||(query&&![item.tokenId,item.nftAddress,metadata[listingKey(item)]?.name,metadata[listingKey(item)]?.collection].some(value=>value?.toLowerCase().includes(query))))return false;
    const price=BigInt(item.price);
    return (bounds.min===undefined||price>=bounds.min)&&(bounds.max===undefined||price<=bounds.max);
  });
  const shown=allNetworks?filtered:[...filtered].sort((a,b)=>sort==="low"?Number(BigInt(a.price)-BigInt(b.price)):sort==="high"?Number(BigInt(b.price)-BigInt(a.price)):b.updatedBlock-a.updatedBlock);
  useEffect(()=>{
    const node=moreRef.current;if(!node||visibleCount>=shown.length)return;
    const observer=new IntersectionObserver(entries=>{if(entries[0].isIntersecting)setVisibleCount(count=>Math.min(count+24,shown.length));},{rootMargin:"240px"});
    observer.observe(node);return()=>observer.disconnect();
  },[visibleCount,shown.length]);
  const cart = data.listings.filter(item => {
    if (item.tokenType === "ERC-1155" || !cartIds.includes(item.id)) return false;
    const saved = savedCartPrice(`hoj-market-cart:${data.chainId}${legacy ? ":legacy" : ""}`, item.id);
    return saved === null || saved === item.price;
  });
  const cartTotal=cart.reduce((total,item)=>total+BigInt(item.price),0n);
  function toggleCart(item:Listing){setCartIds(current=>{const next=current.includes(item.id)?current.filter(id=>id!==item.id):[...current,item.id];try{const key = `hoj-market-cart:${data.chainId}${legacy?":legacy":""}`;saveCartPrice(key,item.id,next.includes(item.id)?item.price:null);window.localStorage.setItem(key,JSON.stringify(next));window.dispatchEvent(new Event("hoj-cart-updated"));}catch{/* Cart remains available for this visit. */}return next;});}
  return <>
    <section className="market-toolbar">
      <div className="market-heading"><h1>{legacy?"Earlier marketplace":"Market"}</h1><p>Browse NFTs listed for sale across supported networks.</p></div>
      <label className="market-item-search"><Search size={17}/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Artwork, collection, or token ID…" aria-label="Search artwork, collection, token ID or contract"/></label>
      {onNetworkChange&&<div className="market-network-controls" role="group" aria-label="Browse network">
        <label className="market-network-picker">
          <span>Choose network</span>
          <select aria-label="Browse network" value={allNetworks?"all":data.chainId} onChange={event=>onNetworkChange(event.target.value==="all"?"all":Number(event.target.value) as MarketplaceChainId)}>{combined&&<option value="all">All networks</option>}{Object.values(marketplaceChains).map(network=><option key={network.id} value={network.id}>{network.name} · {network.currency}</option>)}</select>
        </label>
      </div>}
      <button className={`filter-toggle ${filtersOpen?"active":""}`} onClick={()=>setFiltersOpen(value=>!value)} aria-expanded={filtersOpen}>
        <SlidersHorizontal size={17}/> Filters
      </button>
      <div className="market-view-toggle" role="group" aria-label="Results layout">
        <button type="button" aria-pressed={layout==="grid"} onClick={()=>setLayout("grid")}><Grid2X2 size={14} aria-hidden="true"/> Grid</button>
        <button type="button" aria-pressed={layout==="list"} onClick={()=>setLayout("list")}><List size={14} aria-hidden="true"/> List</button>
      </div>
      {!allNetworks&&<label className="sort-control"><span>Sort by</span><select value={sort} onChange={event=>setSort(event.target.value as "newest"|"low"|"high")} aria-label="Sort NFTs"><option value="newest">Recently listed</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option></select><ChevronDown size={14}/></label>}
      {combined?<Link href="/cart" className="market-cart-button" aria-label="Open cart"><ShoppingCart size={17}/></Link>:<button className={`market-cart-button ${cart.length?"has-items":""}`} onClick={()=>setCartOpen(true)} aria-label={`Open cart with ${cart.length} items`}><ShoppingCart size={17}/><span>Cart</span><b>{cart.length}</b></button>}
    </section>
      {combined && <div className="aura-exhibition-controls">
      <button onClick={() => {
        const params = new URLSearchParams({savedSearch: "1", q: search, collection, sort});
        if (!allNetworks) {
          params.set("chainId", String(data.chainId));
          if (bounds.min !== undefined) params.set("min", formatEther(bounds.min));
          if (bounds.max !== undefined) params.set("max", formatEther(bounds.max));
        }
        const label = [search || (collection !== "all" ? collectionName(collection) : "NFT listings"), data.chain, bounds.max !== undefined && !allNetworks ? `up to ${formatEther(bounds.max)} ${data.currency}` : ""].filter(Boolean).join(" · ");
        try { saveMarketSearch({href: `/market?${params}`, label}); setSaveSearchStatus("Search saved."); }
        catch { setSaveSearchStatus("This browser couldn’t save your search."); }
      }}>Save search</button>
      <span role="status">{saveSearchStatus}</span>
    </div>}
    <span className="market-result-count" role="status">{shown.length.toLocaleString()} items</span>
    <div className="market-filter-chips" aria-label="Active filters">
      {search&&<button onClick={()=>setSearch("")}>Search: {search} ×</button>}
      {collection!=="all"&&<button onClick={()=>setCollection("all")}>{collectionName(collection)} ×</button>}
      {(bounds.min!==undefined||bounds.max!==undefined)&&<button onClick={()=>{setMinPrice("");setMaxPrice("");setBounds(marketPriceBounds("",""));}}>Price filter ×</button>}
      {indexing&&<span role="status">Loading artwork names…</span>}
    </div>
    <div className={`market-browser ${filtersOpen?"":"filters-closed"}`}>
      {filtersOpen&&<aside className="market-filter-panel">
        <div><h2>Filters</h2><button className="market-filter-close" onClick={()=>setFiltersOpen(false)} aria-label="Close filters">Close</button><button type="button" onClick={clearFilters}>Clear all</button></div>
        {!allNetworks&&<details open>
          <summary>Price ({data.currency}) <ChevronDown size={15} aria-hidden="true"/></summary>
          <form onSubmit={event=>{event.preventDefault();if(!draftBounds.error)setBounds(draftBounds);}}>
            <div className="market-price-bounds">
              <input inputMode="decimal" placeholder="Min" aria-label="Minimum price" value={minPrice} onChange={event=>setMinPrice(event.target.value)} aria-invalid={!!draftBounds.error}/>
              <input inputMode="decimal" placeholder="Max" aria-label="Maximum price" value={maxPrice} onChange={event=>setMaxPrice(event.target.value)} aria-invalid={!!draftBounds.error}/>
            </div>
            {draftBounds.error&&<p className="market-filter-error" role="status">{draftBounds.error}</p>}
            <button type="submit" className="market-apply" disabled={!!draftBounds.error}>Apply</button>
          </form>
        </details>}
        <details open>
          <summary>Collection <ChevronDown size={15} aria-hidden="true"/></summary>
          <input type="search" aria-label="Filter collections by contract" placeholder="Search collections…" value={collectionSearch} onChange={event=>setCollectionSearch(event.target.value)}/>
          <label className="market-collection-option"><input type="radio" name="market-collection" checked={collection==="all"} onChange={()=>setCollection("all")}/> All collections <span>{data.listings.length}</span></label>
          {collections.filter(address=>`${address} ${collectionName(address)}`.toLowerCase().includes(collectionSearch.trim().toLowerCase())).map(address=>
            <label className="market-collection-option" key={address}><input type="radio" name="market-collection" checked={collection===address} onChange={()=>setCollection(address)}/> <span title={address}>{collectionName(address)}</span><span>{data.listings.filter(item=>item.nftAddress.toLowerCase()===address).length}</span></label>
          )}
        </details>
        {!onNetworkChange&&<details open>
          <summary>Network <ChevronDown size={15} aria-hidden="true"/></summary>
          <p>{data.chain} · {data.currency}</p>
        </details>}
      </aside>}
      <section className="market-results">
        {loading&&!data.listings.length?<div className="market-skeleton-grid" aria-label="Loading NFTs" role="status">{Array.from({length:12},(_,index)=><div key={index}><span/><p>Loading artwork…</p></div>)}</div>:shown.length?<><div className={`market-listings-grid ${layout==="list"?"market-list-view":""}`}>
          {shown.slice(0,visibleCount).map(item=>{
            const network=getMarketplaceChain(item.chainId);
            const earlier=item.legacy??legacy;
            return <MarketListingCard key={`${item.chainId}:${earlier}:${item.id}`} item={item} currency={network.currency} chain={network.name} legacy={earlier}
              onMetadata={remember} account={account} onBuy={combined?undefined:()=>onBuy(item)} inCart={combined?combinedCart[combinedCartKey(item)]?.includes(item.id)??false:cartIds.includes(item.id)} onToggleCart={()=>combined?toggleCombinedCart(item):toggleCart(item)}/>;
          })}
        </div><div ref={moreRef}/>{shown.length>visibleCount&&<button type="button" className="royal-view-all" onClick={()=>setVisibleCount(count=>count+24)}>Show more NFTs ({visibleCount} of {shown.length})</button>}</>:<div className="market-no-results"><Search size={24}/><h2>{loading?"Loading listings…":data.syncError&&!data.listings.length?"Listings could not be fully loaded":data.configured?data.listings.length?"No matching NFTs":"No active listings on this network":getMarketplaceChain(data.chainId).marketplaceStatus==="live"?`${data.chain} listings unavailable`:`${data.chain} marketplace coming soon`}</h2><p>{loading?"Reading the latest marketplace listings.":(data.listings.length?"Try a different search or collection filter.":data.syncError??(data.configured?"Choose another network or check back when an owner lists an NFT.":getMarketplaceChain(data.chainId).marketplaceStatus==="live"?"Marketplace configuration could not be loaded. Please retry.":"Trading will open after the marketplace contract is deployed."))}</p>{!loading&&data.syncError&&!data.listings.length&&onRetry?<button type="button" onClick={onRetry}>Retry listings</button>:data.listings.length>0&&<button type="button" onClick={clearFilters}>Clear filters</button>}</div>}
      </section>
    </div>
    {cartOpen && cart.length < cartIds.length && <p role="status">Some cart items changed or are unavailable. <Link href="/cart">Review your cart</Link></p>}
    {cartOpen&&<CartDrawer items={cart} currency={data.currency} account={account} total={cartTotal} batchSupported={advancedMarketplace} onClose={()=>setCartOpen(false)} onRemove={item=>toggleCart(item)} onBuy={onBuy} onBatchBuy={()=>onBatchBuy(cart)}/>}
  </>
}

function MarketListingCard({item,currency,chain,legacy,account,onBuy,inCart,onToggleCart,onMetadata}:{item:Listing;currency:string;chain:string;legacy:boolean;account?:`0x${string}`;onBuy?:()=>void;inCart:boolean;onToggleCart?:()=>void;onMetadata:(key:string,value:NonNullable<Awaited<ReturnType<typeof loadCardMetadata>>>)=>void}){
  const previewRef=useRef<HTMLDialogElement>(null);
  const { ref: metadataRef, metadata: nft } = useCardMetadata(item);
  const metadataKey = listingKey(item);
  useEffect(() => { if (nft) onMetadata(metadataKey, nft); }, [metadataKey, nft, onMetadata]);
  const [failedArt,setFailedArt]=useState<string[]>([]);
  const fallback=`/api/nft-image?chainId=${item.chainId}&contract=${item.nftAddress}&tokenId=${item.tokenId}`;
  const art=[fallback,nft?.imageUrl].find(url=>url&&!failedArt.includes(url));
  const video=nft?.videoUrl&&!failedArt.includes(nft.videoUrl)?nft.videoUrl:null;
  const showArt=!!(video||art);
  const saved=useFavorite(favoriteId(item.chainId,item.nftAddress,item.tokenId));
  const href=`/nft/${item.chainId}/${item.nftAddress}/${item.tokenId}${legacy?"?legacy=1":""}`;
  const isSeller=account?.toLowerCase()===item.seller.toLowerCase();
  return <article className="market-listing">
    <Link href={href} className={`market-listing-art ${showArt?"has-image":""}`}>
      {video?<NftCardVideo src={video} poster={nft?.imageUrl} label={nft?.name??`NFT #${item.tokenId}`} style={{width:"100%",height:"100%",objectFit:"contain"}} onError={()=>setFailedArt(current=>[...current,video])}/>:art?<Image src={art} alt={nft?.name??`NFT #${item.tokenId}`} fill unoptimized sizes="(max-width: 700px) 50vw, 220px" style={{objectFit:"contain"}} onError={()=>setFailedArt(current=>[...current,art])}/>:<><span>{chain} · {item.tokenType??"ERC-721"}</span><strong>#{item.tokenId}</strong><i>Artwork unavailable</i></>}
    </Link>
    <dialog ref={previewRef} className="market-art-preview" aria-label={nft?.name??`Token ${item.tokenId}`} onClick={event=>{if(event.target===event.currentTarget)previewRef.current?.close();}}>
      <button className="market-preview-close" onClick={()=>previewRef.current?.close()} aria-label="Close artwork preview"><X size={20}/></button>
      {art&&<img src={art} alt={nft?.name??`Token ${item.tokenId}`}/>}
      <div><small>{nft?.collection??short(item.nftAddress)} · {chain}</small><h2>{nftDisplayName(nft?.name, nft?.collection, item.tokenId)}</h2><p>Listed price: {formatEther(BigInt(item.price))} {currency}</p><p>Availability is checked again on the NFT page.</p><Link href={href}>View NFT <ArrowUpRight size={16}/></Link></div>
    </dialog>
    <div ref={metadataRef} className="market-listing-copy">
      <h2><Link href={href}>{nftDisplayName(nft?.name, nft?.collection, item.tokenId)}</Link></h2>
      <button className={`market-favorite ${saved.favorite?"active":""}`} onClick={saved.toggle} aria-label={saved.favorite?"Remove from favorites":"Add to favorites"}><Heart size={15} fill={saved.favorite?"currentColor":"none"}/></button>
      <small>{nft?.collection??short(item.nftAddress)}</small>
      <div className="market-card-price"><span className="market-chain-badge" data-chain={item.chainId}>{chain}</span><strong>{formatEther(BigInt(item.price))} {currency}{item.tokenType==="ERC-1155"&&" / edition"}<UsdEstimate wei={item.price} currency={currency}/></strong></div>
      <div className="market-card-actions market-visible-actions">
        {BigInt(item.price)>0n&&!isSeller&&(!onBuy||item.tokenType==="ERC-1155"?<Link className="nft-card-buy-now" href={href}>Buy now <ArrowUpRight size={15}/></Link>:account?<button className="nft-card-buy-now" onClick={onBuy}>Buy now <ArrowUpRight size={15}/></button>:<ConnectButton.Custom>{({openConnectModal})=><button className="nft-card-buy-now" onClick={openConnectModal}>Buy now <ArrowUpRight size={15}/></button>}</ConnectButton.Custom>)}
        <button className="market-preview-button" onClick={()=>previewRef.current?.showModal()} aria-label={`Preview ${nft?.name??`token ${item.tokenId}`}`}>Quick look</button>
        {onToggleCart&&item.tokenType!=="ERC-1155"&&<button className={inCart?"active":""} onClick={onToggleCart} aria-label={inCart?"Remove from cart":"Add to cart"}><ShoppingCart size={14}/>{inCart?"Added":"Add"}</button>}
      </div>
    </div>
  </article>
}

function CartDrawer({items,currency,account,total,batchSupported,onClose,onRemove,onBuy,onBatchBuy}:{items:Listing[];currency:string;account?:`0x${string}`;total:bigint;batchSupported:boolean;onClose:()=>void;onRemove:(item:Listing)=>void;onBuy:(item:Listing)=>void;onBatchBuy:()=>void}){
  return <div className="cart-backdrop" role="dialog" aria-modal="true" aria-label="Shopping cart" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}><aside className="cart-drawer"><header><div><span>MARKETPLACE CART</span><h2>Your selections</h2></div><button onClick={onClose} aria-label="Close cart"><X size={18}/></button></header><Link className="cart-page-link" href="/cart">View full cart</Link>{items.length?<><div className="cart-items">{items.map(item=><article key={item.id}><div><span>ERC-721 · #{item.tokenId}</span><strong>{short(item.nftAddress)}</strong><small>{formatEther(BigInt(item.price))} {currency}<UsdEstimate wei={item.price} currency={currency}/></small></div><button onClick={()=>onRemove(item)} aria-label={`Remove token ${item.tokenId} from cart`}><Trash2 size={15}/></button>{account?<button className="cart-buy" onClick={()=>onBuy(item)}>Buy now <ArrowUpRight size={14}/></button>:<ConnectButton.Custom>{({openConnectModal})=><button className="cart-buy" onClick={openConnectModal}>Connect to buy <Wallet size={14}/></button>}</ConnectButton.Custom>}</article>)}</div><footer><span>SUBTOTAL · {items.length} {items.length===1?"ITEM":"ITEMS"}</span><strong>{formatEther(total)} {currency}<UsdEstimate wei={total} currency={currency}/></strong><PurchaseSummary network={getMarketplaceChain(items[0].chainId).name} source="House of Joshi" amount={`${formatEther(total)} ${currency}`}/>{batchSupported&&account&&items.length>1?<button className="batch-checkout" onClick={onBatchBuy}>Buy all in one transaction <ShoppingCart size={15}/></button>:<p>{batchSupported?"Connect your wallet to use batch checkout.":"Each NFT is settled separately until the upgraded marketplace contract is deployed on this network."}</p>}</footer></>:<div className="cart-empty"><ShoppingCart size={28}/><h3>Your cart is empty.</h3><p>Add listed NFTs to keep them together while you browse.</p><button onClick={onClose}>Continue browsing</button></div>}</aside></div>;
}

function MarketNftDetail({listing,details,account,advancedMarketplace,onClose,onBuy,onOffer,onDelist}:{listing:Listing;details:{nft:WalletNft|null;loading:boolean;error:string};account?:`0x${string}`;advancedMarketplace:boolean;onClose:()=>void;onBuy:()=>void;onOffer:(amount:string)=>void;onDelist:()=>void}){
  const[offer,setOffer]=useState("");
  const nft=details.nft;const chain=getMarketplaceChain(listing.chainId);const isSeller=!!account&&account.toLowerCase()===listing.seller.toLowerCase();
  return <div className="nft-detail-backdrop" role="dialog" aria-modal="true" aria-label="Listed NFT details" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><article className="nft-detail"><button className="nft-detail-close" onClick={onClose} aria-label="Close NFT details"><X size={18}/></button>{nft?.imageUrl?<div className="nft-detail-image"><img src={nft.imageUrl} alt={nft.name??`NFT #${listing.tokenId}`}/></div>:<div className="nft-detail-image empty"/>}<div className="nft-detail-copy"><small>{nft?.collection??short(listing.nftAddress)} · {chain.name} · ERC-721</small><h2>{nft?.name??`Token #${listing.tokenId}`}</h2><p className="nft-token-id">#{listing.tokenId} · {short(listing.nftAddress)}</p>{details.loading&&<p className="nft-description">Loading verified metadata…</p>}{details.error&&<p className="nft-description">{details.error}</p>}{nft?.description&&<p className="nft-description">{nft.description}</p>}{nft&&nft.traits.length>0&&<section className="nft-traits"><span>TRAITS</span><div>{nft.traits.map(trait=><article key={`${trait.type}:${trait.value}`}><small>{trait.type}</small><strong>{trait.value}</strong></article>)}</div></section>}<div className="listing-price-panel"><span>LISTING PRICE</span><strong>{formatEther(BigInt(listing.price))} {chain.currency}<UsdEstimate wei={listing.price} currency={chain.currency}/></strong><small>Seller · {short(listing.seller)}</small></div>{advancedMarketplace&&account&&!isSeller&&<form className="offer-form" onSubmit={event=>{event.preventDefault();if(Number(offer)>0)onOffer(offer);}}><label><span>MAKE A 7-DAY OFFER</span><input value={offer} onChange={event=>setOffer(event.target.value)} inputMode="decimal" placeholder={`Amount in ${chain.currency}`}/></label><button disabled={Number(offer)<=0}>Place offer</button></form>}{!advancedMarketplace&&account&&!isSeller&&<p className="marketplace-upgrade-note">Offers will activate on {chain.name} after the version 2 marketplace contract is deployed.</p>}<div className="nft-detail-actions">{isSeller?<button className="delist-button" onClick={onDelist}>Delist NFT <X size={15}/></button>:account?<button onClick={onBuy}>Buy now <ArrowUpRight size={15}/></button>:<ConnectButton.Custom>{({openConnectModal})=><button onClick={openConnectModal}>Connect to buy <Wallet size={15}/></button>}</ConnectButton.Custom>}<Link href={`/nft/${listing.chainId}/${listing.nftAddress}/${listing.tokenId}`}>Open NFT page <ArrowUpRight size={14}/></Link>{nft?.externalUrl&&<a href={nft.externalUrl} target="_blank" rel="noreferrer">Collection link <ExternalLink size={14}/></a>}<a href={tokenUrl(listing.chainId,listing.nftAddress,listing.tokenId)} target="_blank" rel="noreferrer">View on {chain.name} explorer <ExternalLink size={14}/></a></div></div></article></div>;
}
function ListingTile({item,action,hidePrice=false}:{item:Listing;action:React.ReactNode;hidePrice?:boolean}){const chain=getMarketplaceChain(item.chainId);return <article className="portal-card"><div className="portal-token"><span>{chain.name} · ERC-721</span><strong>#{item.tokenId}</strong><i>{short(item.nftAddress)}</i></div><div className="portal-card-copy"><small>{short(item.nftAddress)}</small><h2>Token #{item.tokenId}</h2><p>Seller · {short(item.seller)}</p>{!hidePrice&&<div><span>Total price</span><strong>{formatEther(BigInt(item.price))} {chain.currency}</strong></div>}{action}</div></article>}

function NftDetail({item,chainId,onClose,onList}:{item:WalletNft;chainId:MarketplaceChainId;onClose:()=>void;onList:()=>void}){const chain=getMarketplaceChain(chainId);const tokenType=item.tokenType??"ERC-721";return <div className="nft-detail-backdrop" role="dialog" aria-modal="true" aria-label="NFT details" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><article className="nft-detail"><button className="nft-detail-close" onClick={onClose} aria-label="Close NFT details"><X size={18}/></button>{item.imageUrl?<div className="nft-detail-image"><img src={item.imageUrl} alt={nftDisplayName(item.name, item.collection, item.tokenId)}/></div>:<div className="nft-detail-image empty"/>}<div className="nft-detail-copy"><small>{item.collection??short(item.contractAddress)} · {chain.name} · {tokenType}</small><h2>{nftDisplayName(item.name, item.collection, item.tokenId)}</h2><p className="nft-token-id">#{item.tokenId} · {short(item.contractAddress)}{item.quantity&&item.quantity!=="1"?` · Quantity ${item.quantity}`:""}</p>{item.description&&<p className="nft-description">{item.description}</p>}{item.traits.length>0&&<section className="nft-traits"><span>TRAITS</span><div>{item.traits.map(trait=><article key={`${trait.type}:${trait.value}`}><small>{trait.type}</small><strong>{trait.value}</strong></article>)}</div></section>}<div className="nft-detail-actions">{tokenType==="ERC-721"&&<button onClick={onList}>List this NFT <ArrowUpRight size={15}/></button>}{item.externalUrl&&<a href={item.externalUrl} target="_blank" rel="noreferrer">Collection link <ExternalLink size={14}/></a>}<a href={tokenUrl(chainId,item.contractAddress,item.tokenId)} target="_blank" rel="noreferrer">View on {chain.name} explorer <ExternalLink size={14}/></a></div></div></article></div>}

function ActivityView({items,loading}:{items:Activity[];loading:boolean}){if(!items.length)return <Empty eyebrow={loading?"SYNCING":"NO EVENTS"} title={loading?"Reading confirmed blocks.":"No activity recorded."} detail="Contract events will appear here after confirmation."/>;return <div className="portal-activity">{items.map(x=>{const chain=getMarketplaceChain(x.chainId);return <a key={x.id} href={transactionUrl(x.chainId,x.transactionHash)} target="_blank" rel="noreferrer"><b>{x.eventType.toUpperCase()}</b><span>{x.nftAddress&&x.tokenId?`${short(x.nftAddress)} · #${x.tokenId}`:x.seller?short(x.seller):"Marketplace"}</span><span>{x.price?`${formatEther(BigInt(x.price))} ${chain.currency}`:"—"}</span><span>{chain.name} · Block {x.blockNumber}</span><ExternalLink size={14}/></a>})}</div>}

function AccountView({connected,configured,listings,activity,account,proceeds,onCancel,onWithdraw,currency,walletNfts,chainId,legacy}:{connected:boolean;configured:boolean;listings:Listing[];activity:Activity[];account?:`0x${string}`;proceeds:bigint;onCancel:(x:Listing)=>void;onWithdraw:()=>void;currency:string;walletNfts:{nfts:WalletNft[];loading:boolean;error:string};chainId:MarketplaceChainId;legacy:boolean}){
  const[layout,setLayout]=useState<"grid"|"list">("grid");
  const[active,setActive]=useState<WalletNft|null>(null);
  const[section,setSection]=useState<"owned"|"listed"|"history">("owned");
  const[query,setQuery]=useState("");
  const chain=getMarketplaceChain(chainId);
  if(!connected)return <ConnectButton.Custom>{({openConnectModal})=><Empty eyebrow="WALLET REQUIRED" title="Connect to view your NFTs." detail="NFTs held by your wallet, active listings, and withdrawable proceeds will appear here for the selected network." action={<button onClick={openConnectModal}>Connect wallet <Wallet size={15}/></button>}/>}</ConnectButton.Custom>;
  const normalized=query.trim().toLowerCase();
  const owned=walletNfts.nfts.filter(item=>!normalized||(item.name??"").toLowerCase().includes(normalized)||(item.collection??"").toLowerCase().includes(normalized)||item.tokenId.includes(normalized)||item.contractAddress.toLowerCase().includes(normalized));
  const history=activity.filter(item=>account&&(["sold","offer_accepted"].includes(item.eventType))&&(item.seller?.toLowerCase()===account.toLowerCase()||item.buyer?.toLowerCase()===account.toLowerCase()));
  return <><nav className="profile-management"><button className={section==="owned"?"active":""} onClick={()=>setSection("owned")}>Owned <b>{walletNfts.nfts.length}</b></button><button className={section==="listed"?"active":""} onClick={()=>setSection("listed")}>Listed <b>{listings.length}</b></button><button className={section==="history"?"active":""} onClick={()=>setSection("history")}>Sales & purchases <b>{history.length}</b></button><label><Search size={15}/><input value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search your NFTs"/></label></nav>
    {section==="owned"&&<section className="profile-wallet-section">
      <div className="wallet-nfts-head">
        <div><span>YOUR {chain.name.toUpperCase()} NFTs</span><small>{walletNfts.loading?"Loading your wallet…":`${walletNfts.nfts.length} NFTs found`}</small></div>
        <div className="layout-toggle" aria-label="NFT view"><button className={layout==="grid"?"active":""} type="button" onClick={()=>setLayout("grid")} aria-label="Grid view"><Grid2X2 size={14}/></button><button className={layout==="list"?"active":""} type="button" onClick={()=>setLayout("list")} aria-label="List view"><List size={16}/></button></div>
      </div>
      {walletNfts.error?<p className="wallet-nfts-message">{walletNfts.error}</p>:walletNfts.loading?<p className="wallet-nfts-message">Reading verified NFT holdings from the {chain.name} network…</p>:owned.length?<div className={`wallet-nft-grid profile-nft-grid ${layout}`}>{owned.map(item=><button className="wallet-nft" type="button" key={`${item.contractAddress}:${item.tokenId}`} onClick={()=>setActive(item)}>{item.imageUrl?<span className="wallet-nft-image"><img src={item.imageUrl} alt={nftDisplayName(item.name, item.collection, item.tokenId)}/></span>:<span className="wallet-nft-image empty"/>}<span>{item.collection??short(item.contractAddress)}</span><strong>{nftDisplayName(item.name, item.collection, item.tokenId)}</strong><small>#{item.tokenId} · {item.tokenType??"ERC-721"}</small></button>)}</div>:<p className="account-empty">No matching NFTs were found in this wallet on {chain.name}.</p>}
    </section>}
    <div className="account-balance"><span>WITHDRAWABLE PROCEEDS</span><strong>{formatEther(proceeds)} {currency}</strong><button disabled={!configured||proceeds===0n} onClick={onWithdraw}>Withdraw proceeds <ArrowUpRight/></button></div>
    {section==="listed"&&<div className="account-section"><span className="section-no">ACTIVE LISTINGS</span>{listings.length?<div className="portal-grid account-grid">{listings.map(x=><ListingTile key={x.id} item={x} hidePrice={legacy} action={<button onClick={()=>onCancel(x)}>Cancel listing</button>}/>)}</div>:<p className="account-empty">You have no active listings on this network.</p>}</div>}
    {section==="history"&&<div className="account-section"><span className="section-no">CONFIRMED SALES & PURCHASES</span>{history.length?<div className="profile-history">{history.map(item=><a key={item.id} href={transactionUrl(item.chainId,item.transactionHash)} target="_blank" rel="noreferrer"><span>{item.seller?.toLowerCase()===account?.toLowerCase()?"SOLD":"PURCHASED"}</span><strong>Token #{item.tokenId}</strong>{!legacy&&<small>{item.price?`${formatEther(BigInt(item.price))} ${currency}`:"—"}</small>}<ExternalLink size={14}/></a>)}</div>:<p className="account-empty">No confirmed sales or purchases were found on this network.</p>}</div>}
    {active&&<NftDetail item={active} chainId={chainId} onClose={()=>setActive(null)} onList={()=>{window.location.href=`/nft/${chainId}/${active.contractAddress}/${active.tokenId}`;}}/>}
  </>;
}

function ProtocolView(){return <div className="protocol-grid"><article><span>01</span><h2>Non-custodial</h2><p>Listed NFTs stay in the owner’s wallet. A valid approval and payment are required for a purchase.</p></article><article><span>02</span><h2>Fee and royalties</h2><p>The marketplace charges 2% of the sale price. Collections implementing ERC-2981 may also receive creator royalties. Wallet gas fees are separate.</p></article><article><span>03</span><h2>Collection approval</h2><p>The first listing may need a separate approval transaction for that collection and marketplace contract. Approval covers other NFTs in that collection until revoked.</p></article><article><span>04</span><h2>V8 bulk listing</h2><p>In Profile, select up to 20 ERC-721 NFTs from one collection, set individual prices, review, and confirm. After collection approval, a batch uses one listing transaction.</p></article><article><span>05</span><h2>Chain and index status</h2><p>Listings, proceeds, and settlement stay on their original network. An indexing warning means visible activity may be incomplete; check the chain explorer for onchain confirmation.</p></article></div>}

function Empty({eyebrow,title,detail,action}:{eyebrow:string;title:string;detail:string;action?:React.ReactNode}){return <div className="portal-empty"><span>{eyebrow}</span><h2>{title}</h2><p>{detail}</p>{action}</div>}
