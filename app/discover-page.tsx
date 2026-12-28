"use client";

import { useBrowseSnapshot } from "@/app/components/browse-history";

import { isShibMagazine, shibMagazine } from "@/lib/shib-magazine";
import { nftDisplayName } from "@/lib/nft-display-name";
import { useCardMetadata } from "./components/nft-card-metadata";

import { ArrowUpRight, ChevronLeft, ChevronRight, Search, ImageIcon, Maximize2, X } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { formatEther } from "viem";
import { getMarketplaceChain, marketplaceChains, type MarketplaceChainId } from "@/lib/marketplace-chains";
import { DISCOVER_REFRESH_INTERVAL, onMarketplaceUpdate } from "@/lib/marketplace-refresh";
import { UsdEstimate } from "./components/usd-estimate";
import { NftCardVideo } from "./components/nft-card-video";

type IndexedListing = {
  currency?: "WETH";
  id: string;
  chainId: MarketplaceChainId;
  nftAddress: `0x${string}`;
  tokenId: string;
  seller: `0x${string}`;
  price: string;
  transactionHash: `0x${string}`;
  createdBlock: number;
  updatedBlock: number;
  listedAt?: number | null;
  legacy?:boolean;
  tokenType?: "ERC-721" | "ERC-1155";
};

type IndexerResponse = {
  chainId: MarketplaceChainId;
  configured: boolean;
  legacy?: boolean;
  stale?: boolean;
  verifiedAt?: number;
  listings: IndexedListing[];
  syncError?: string | null;
};

function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function FeaturedArtwork({ listing, media, metadataLoaded, onExpand }: { listing: IndexedListing; media:{imageUrl?:string|null;videoUrl?:string|null}|null; metadataLoaded:boolean; onExpand: (url: string) => void }) {
  const [failedUrls,setFailedUrls]=useState<string[]>([]);
  const resolver=`/api/nft-image?chainId=${listing.chainId}&contract=${listing.nftAddress}&tokenId=${listing.tokenId}`;
  const video=media?.videoUrl&&!failedUrls.includes(media.videoUrl)?media.videoUrl:null;
  const image=[resolver,media?.imageUrl].find(url=>url&&!failedUrls.includes(url));
  const fail=(url:string)=>setFailedUrls(current=>current.includes(url)?current:[...current,url]);
  if(video)return <NftCardVideo src={video} poster={media?.imageUrl} label={`NFT #${listing.tokenId}`} className="royal-featured-artwork" onError={()=>fail(video)}/>;
  if(!image)return <div className="royal-nft-placeholder"><ImageIcon size={36} aria-label={metadataLoaded?"Artwork unavailable":"Loading artwork"}/></div>;
  return <>
    <Image src={image} alt={`NFT #${listing.tokenId}`} fill unoptimized sizes="(max-width: 620px) 90vw, (max-width: 1100px) 45vw, 25vw" className="royal-featured-artwork" onError={()=>fail(image)}/>
    <button type="button" className="royal-expand-button" onClick={event=>{event.preventDefault();onExpand(image);}} aria-label="Expand image"><Maximize2 size={20}/></button>
  </>;
}


const nftKey=(nft:IndexedListing)=>`${nft.legacy?"legacy":"current"}:${nft.id}`;

function newestFirst(a: IndexedListing, b: IndexedListing) {
  // Block heights are only comparable within one network.
  return (b.listedAt ?? 0) - (a.listedAt ?? 0)
    || (a.chainId === b.chainId ? b.updatedBlock - a.updatedBlock : a.chainId - b.chainId)
    || a.id.localeCompare(b.id);
}

function DiscoverNftCard({nft,onExpand}:{nft:IndexedListing;onExpand:(url:string)=>void}){
  const { ref, metadata, loaded: metadataLoaded } = useCardMetadata(nft);
  const chain=getMarketplaceChain(nft.chainId);
  const href=`/nft/${nft.chainId}/${nft.nftAddress}/${nft.tokenId}${nft.legacy?"?legacy=1":""}`;
  return <div ref={ref} className="nft-card-with-action">
    <Link href={href} className="royal-nft-card" prefetch={false}>
      <div className="royal-nft-image"><FeaturedArtwork listing={nft} media={metadata} metadataLoaded={metadataLoaded} onExpand={onExpand}/><div className="royal-nft-overlay"><span className="royal-quick-view" aria-hidden="true"><Search size={20}/></span></div></div>
      <div className="royal-nft-info">
        <div className="royal-nft-collection"><span>{chain.name}</span><strong>{metadata?.collection??shortAddress(nft.nftAddress)}</strong></div>
        <h3>{nftDisplayName(metadata?.name, metadata?.collection, nft.tokenId)}</h3>
        <div className="royal-nft-price"><span>{nft.tokenType === "ERC-1155" ? "Price per edition" : "Current price"}</span><strong>{formatEther(BigInt(nft.price))} {nft.currency ?? chain.currency}<UsdEstimate wei={nft.price} currency={nft.currency ?? chain.currency}/></strong></div>
      </div>
    </Link>
    {BigInt(nft.price)>0n&&<Link className="nft-card-buy-now" href={href} prefetch={false}>Buy now <ArrowUpRight size={15}/></Link>}
  </div>;
}

function RecentCollectionCard({ listing }: { listing: IndexedListing }) {
  const { ref, metadata } = useCardMetadata(listing);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const [contractName, setContractName] = useState<string>();
  const { chainId, nftAddress } = listing;
  const knownName = isShibMagazine(chainId, nftAddress) ? shibMagazine.name : metadata?.collection?.trim();
  useEffect(() => {
    if (knownName) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ chainId: String(chainId), contract: nftAddress.toLowerCase() });
    void fetch(`/api/contract-info?${query}`, { signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<{ name?: string | null; symbol?: string | null }> : null)
      .then(data => {
        if (!controller.signal.aborted) setContractName(data?.name?.trim() || data?.symbol?.trim());
      }).catch(() => {});
    return () => controller.abort();
  }, [chainId, nftAddress, knownName]);
  const name = knownName || contractName || "Collection";
  const resolver = `/api/nft-image?${new URLSearchParams({
    chainId: String(listing.chainId), contract: listing.nftAddress, tokenId: listing.tokenId,
  })}`;
  const artwork = [metadata?.imageUrl, resolver].find(url => url && !failedImages.includes(url));
  return <div ref={ref} className="discover-recent-card">
    <Link href={`/collection/${listing.chainId}/${listing.nftAddress}`} prefetch={false}>
      <div className="discover-recent-art">
        {artwork ? <Image src={artwork} alt="" fill unoptimized sizes="(max-width: 640px) 72vw, 340px" onError={() => setFailedImages(current => [...current, artwork])} />
          : <ImageIcon size={28} aria-hidden="true" />}
      </div>
      <div className="discover-recent-caption">
        <span>{getMarketplaceChain(listing.chainId).name}</span>
        <strong title={knownName || contractName || listing.nftAddress}>{name}</strong>
        <ArrowUpRight size={17} aria-hidden="true" />
        <span className="discover-recent-price">
          Latest listing · {formatEther(BigInt(listing.price))} {listing.currency ?? getMarketplaceChain(chainId).currency}
          {listing.tokenType === "ERC-1155" ? " per edition" : ""}
        </span>
      </div>
    </Link>
  </div>;
}

function RecentCollections({ listings, loading }: { listings: IndexedListing[]; loading: boolean }) {
  const rail = useRef<HTMLDivElement>(null);
  const seen = new Set<string>();
  const collections = [...listings].sort(newestFirst).filter(item => {
    const key = `${item.chainId}:${item.nftAddress.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 5);

  function scrollCards(direction: number) {
    const node = rail.current;
    if (!node) return;
    const first = node.firstElementChild;
    const second = first?.nextElementSibling;
    const step = first && second ? second.getBoundingClientRect().left - first.getBoundingClientRect().left : node.clientWidth;
    node.scrollBy({
      left: direction * step,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return <section className="discover-recent-collections" aria-labelledby="recent-collections-heading">
    <div className="discover-recent-heading">
      <h2 id="recent-collections-heading">Recently listed collections</h2>
      {collections.length > 1 && <div className="discover-recent-controls">
        <button type="button" onClick={() => scrollCards(-1)} aria-label="Previous collections"><ChevronLeft size={20} /></button>
        <button type="button" onClick={() => scrollCards(1)} aria-label="Next collections"><ChevronRight size={20} /></button>
      </div>}
    </div>
    {collections.length ? <div ref={rail} className="discover-recent-rail" tabIndex={0} role="region" aria-label="Scroll recently listed collections">
      {collections.map(item => <RecentCollectionCard key={nftKey(item)} listing={item} />)}
    </div> : <p role="status">{loading ? "Loading recently listed collections…" : "No active collections could be loaded."}</p>}
  </section>;
}

export default function Home({ children }: { children?: import("react").ReactNode } = {}) {
  const [featuredNFTs, setFeaturedNFTs] = useState<IndexedListing[]>([]);
  const [verifiedByChain,setVerifiedByChain]=useState<Partial<Record<MarketplaceChainId,number>>>({});
  const [feedIssues,setFeedIssues]=useState<Record<string,string|undefined>>({});
  const [loadedChains,setLoadedChains]=useState<number[]>([]);
  const retryListings = useRef<(chainId?: number) => void>(() => {});
  const [loading, setLoading] = useState(true);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [activeChain,setActiveChain]=useState<MarketplaceChainId|"all">("all");
  useBrowseSnapshot("discover", { activeChain }, view => setActiveChain(view.activeChain));
  const liveChainIds=(Object.keys(marketplaceChains).map(Number) as MarketplaceChainId[]).filter(id=>marketplaceChains[id].marketplaceStatus==="live");
  const visibleChainIds=activeChain==="all"?liveChainIds:liveChainIds.filter(id=>id===activeChain);
  const latest = featuredNFTs.filter(item => activeChain === "all" || item.chainId === activeChain)
    .sort(newestFirst).slice(0, 6);
  const failed = visibleChainIds.filter(id => feedIssues[`${id}:current`]);
  const checking = visibleChainIds.some(id => !loadedChains.includes(id));
  const checkedAt = activeChain === "all" ? undefined : verifiedByChain[activeChain];

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    let refreshing = false;
    let refreshAgain = false;
    let refreshFresh = false;
    const responses = new Map<string, IndexerResponse>();
    const liveChains = (Object.keys(marketplaceChains).map(Number) as MarketplaceChainId[])
      .filter(chainId => marketplaceChains[chainId].marketplaceStatus === "live");
    const feeds:Array<{chainId:MarketplaceChainId;legacy:boolean}>=liveChains.map(chainId=>({chainId,legacy:false}));


    function renderMarketplaceData() {
      const listings: IndexedListing[] = [];
      const verified: Partial<Record<MarketplaceChainId, number>> = {};
      for (const data of responses.values()) {
        if (!data.configured || data.stale) continue;
        if (!data.legacy && data.verifiedAt) verified[data.chainId] = data.verifiedAt;
        listings.push(...data.listings);
      }
      setVerifiedByChain(verified);
      setFeaturedNFTs(listings);
    }

    async function loadMarketplaceData(onlyChainId?: number, fresh = false) {
      if (refreshing) { refreshAgain = true; refreshFresh ||= fresh; return; }
      refreshing = true;
      try {
      await Promise.allSettled(feeds.filter(feed => onlyChainId === undefined || feed.chainId === onlyChainId).map(async ({chainId,legacy}) => {
        const feedKey = `${chainId}:${legacy ? "legacy" : "current"}`;
        try {
          const res = await fetch(`/api/indexer?tokens=1&chainId=${chainId}&view=discover${legacy ? "&legacy=1" : ""}${fresh ? "&fresh=1" : ""}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]) });
          const data = await res.json() as IndexerResponse;
          if (!mounted) return;
          const issue = legacy && res.status === 404 ? undefined
            : data.stale ? "Live verification is unavailable. Retry to check for active listings."
            : data.syncError ?? (!res.ok ? "Listings could not be loaded. Please retry." : undefined);
          setFeedIssues(current => ({ ...current, [feedKey]: issue }));
          if (res.ok) responses.set(feedKey, data);
          else responses.delete(feedKey);
          renderMarketplaceData();
        } catch {
          if (!mounted) return;
          responses.delete(feedKey);
          setFeedIssues(current => ({ ...current, [feedKey]: "Listings could not be loaded. Please retry." }));
          renderMarketplaceData();
        }
        finally { if(mounted&&!legacy)setLoadedChains(current=>current.includes(chainId)?current:[...current,chainId]); }
      }));
      if (mounted) setLoading(false);
      } finally { refreshing = false; if (refreshAgain && mounted) { refreshAgain = false; const needsFresh = refreshFresh; refreshFresh = false; void loadMarketplaceData(undefined, needsFresh); } }
    }

    retryListings.current = chainId => { void loadMarketplaceData(chainId, true); };
    void loadMarketplaceData();
    let lastRefresh=Date.now();
    const timer = window.setInterval(() => { if (!document.hidden) {lastRefresh=Date.now();void loadMarketplaceData();} }, DISCOVER_REFRESH_INTERVAL);
    const onFocus = () => { if (!document.hidden&&Date.now()-lastRefresh>=DISCOVER_REFRESH_INTERVAL) {lastRefresh=Date.now();void loadMarketplaceData();} };
    window.addEventListener("focus", onFocus);
    const unsubscribe = onMarketplaceUpdate(chainId => { void loadMarketplaceData(chainId, true); });
    return () => { mounted = false; controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", onFocus); unsubscribe(); };
  }, []);

  return (
    <main className="royal-homepage discover-page">
      <section className="discover-intro">
        <div className="discover-intro-head">
          <div><h1>Discover</h1><p className="discover-welcome">Find art that feels like you. Explore, save your favourites, and meet the artist behind the work.</p></div>
          <form action="/search" method="get" className="nft-inline-search discover-nft-search" role="search">
            <Search size={18} aria-hidden="true"/>
            <input type="search" name="q" aria-label={activeChain==="all"?"Search all NFTs":`Search ${getMarketplaceChain(activeChain).name} NFTs`} placeholder="Search collections or tokens…"/>
            {typeof activeChain==="number"&&<input type="hidden" name="chainId" value={activeChain}/>}
            <button type="submit" aria-label="Search NFTs"><ArrowUpRight size={17} aria-hidden="true" /></button>
          </form>
        </div>
      </section>

      <RecentCollections listings={featuredNFTs} loading={loading} />
      <section className="discover-listings" aria-labelledby="available-nfts">
        <div className="discover-listings-heading">
          <h2 id="available-nfts">Latest listings</h2>
          <Link href={activeChain === "all" ? "/market" : `/market?chainId=${activeChain}`} className="royal-view-all">View all listings <ArrowUpRight size={16} aria-hidden="true" /></Link>
        </div>
        <div className="discover-chain-pills" role="group" aria-label="Filter by network">
          <span className="discover-chain-label">Networks</span>
          <button type="button" aria-pressed={activeChain==="all"} onClick={()=>setActiveChain("all")}>All networks</button>
          {(Object.keys(marketplaceChains).map(Number) as MarketplaceChainId[]).filter(id=>marketplaceChains[id].marketplaceStatus==="live").map(id=><button key={id} type="button" aria-pressed={activeChain===id} onClick={()=>setActiveChain(id)}>{marketplaceChains[id].name}</button>)}
        </div>

        <div className="discover-network-section">
          {checkedAt && <p className="discover-shelf-note">Current marketplace checked <time dateTime={new Date(checkedAt).toISOString()}>{new Date(checkedAt).toLocaleString()}</time></p>}
          {latest.length > 0 && <div className="royal-nfts-grid">
            {latest.map(nft => <DiscoverNftCard key={nftKey(nft)} nft={nft} onExpand={setLightboxImage} />)}
          </div>}
          {checking && <p role="status">Checking latest listings…</p>}
          {!checking && !latest.length && !failed.length && <p>No active listings yet.</p>}
          {failed.length > 0 && <p role="status">
            Some listings could not be verified on {failed.map(id => marketplaceChains[id].name).join(", ")}.{" "}
            <button type="button" className="royal-view-all" onClick={() => retryListings.current(activeChain === "all" ? undefined : activeChain)}>Retry listings</button>
          </p>}
        </div>
      </section>

      {/* Lightbox for full image view */}
      {lightboxImage && (
        <div
          className="royal-lightbox"
          onClick={() => setLightboxImage(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Image lightbox"
        >
          <button
            className="royal-lightbox-close"
            onClick={() => setLightboxImage(null)}
            aria-label="Close lightbox"
          >
            <X size={24} />
          </button>
          <div className="royal-lightbox-content" onClick={(e) => e.stopPropagation()}>
            <img
              src={lightboxImage}
              alt="Full size NFT image"
              onClick={() => setLightboxImage(null)}
            />
          </div>
        </div>
      )}
      {children}
    </main>
  );
}
