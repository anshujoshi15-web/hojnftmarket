"use client";

import { useAccount } from "wagmi";
import { collectionHistory, collectionOrder, collectionSorts, type History } from "@/lib/collection-sort";
import type { IndexedOffer } from "@/lib/marketplace-abi";
import { isShibMagazine, shibMagazine } from "@/lib/shib-magazine";
import { nftDisplayName } from "@/lib/nft-display-name";
import { CollectionContractStatus } from "@/app/components/collection-contract-status";
import { NftReportLink } from "@/app/components/nft-report-link";
import { saveCartPrice } from "@/lib/cart-price";

import { FollowCollection } from "@/app/components/followed-collections";
import { ImageIcon, TrendingUp, Activity, Users, DollarSign, Zap, Clock, Heart, ExternalLink, Check, Grid3X3, List, ShoppingCart, Filter, Search, SlidersHorizontal, X, Maximize2 } from "lucide-react";
import { useBrowseSnapshot } from "@/app/components/browse-history";
import { useState, useEffect } from "react";
import { getMarketplaceChain, type MarketplaceChainId } from "@/lib/marketplace-chains";
import { formatEther, parseEther } from "viem";
import Link from "next/link";
import { UsdEstimate } from "../../../components/usd-estimate";
import { NftCardVideo } from "../../../components/nft-card-video";

type NftMetadata = {
  name: string | null;
  collection: string | null;
  imageUrl: string | null;
  videoUrl?: string | null;
  description: string | null;
  externalUrl: string | null;
  traits: Array<{ type: string; value: string }>;
};

type ListedNft = NftMetadata & { listing: IndexedListing };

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
  tokenType?: "ERC-721" | "ERC-1155";
  legacy?: boolean;
};

type IndexedActivity = {
  id: string;
  chainId: MarketplaceChainId;
  eventType: "listed" | "sold" | "canceled" | "withdrawn";
  nftAddress: `0x${string}` | null;
  tokenId: string | null;
  seller: `0x${string}` | null;
  buyer: `0x${string}` | null;
  price: string | null;
  transactionHash: `0x${string}`;
  blockNumber: number;
  logIndex: number;
};

type IndexerResponse = {
  offers?: IndexedOffer[];
  listings: IndexedListing[];
  activity: IndexedActivity[];
  collections?: Array<{ nftAddress: string; floorPrice: string; listingCount: number }>;
  sync?: { caughtUp: boolean } | null;
  configured?: boolean;
  syncError?: string | null;
};

type CollectionStats = {
  totalItems: number;
  totalOwners: number;
  totalVolume: bigint;
  floorPrice: bigint;
  listedItems: number;
  totalSales: number;
  averagePrice: bigint;
  highestSale: bigint;
  createdDate: string | null;
  mintedPercentage: number;
};

type CollectionData = {
  name: string;
  description: string | null;
  banner: string | null;
  avatar: string | null;
  externalUrl: string | null;
  socialLinks: Record<string, string>;
  verified: boolean;
  creator: string | null;
  royaltyRecipient: string | null;
  royaltyPercentage: number | null;
  totalSupply: number | null;
  mintedDate: string | null;
  contractType: string | null;
  standard: string | null;
};

export default function CollectionPage({ params }: { params: Promise<{ chainId: string; contract: string }> }) {
  const [collectionData, setCollectionData] = useState<CollectionData | null>(null);
  const [nfts, setNfts] = useState<ListedNft[]>([]);
  const [visibleItems,setVisibleItems]=useState(20);
  const [allListings, setAllListings] = useState<IndexedListing[]>([]);
  const [sweepQuantity, setSweepQuantity] = useState(2);
  const [collectionChainId, setCollectionChainId] = useState<MarketplaceChainId | null>(null);
  const [contractAddress, setContractAddress] = useState<string>("");
  const [activity, setActivity] = useState<IndexedActivity[]>([]);
  const [stats, setStats] = useState<CollectionStats | null>(null);
  const [floorComplete, setFloorComplete] = useState(false);
  const [currency, setCurrency] = useState("ETH");
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<string>("items");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [sortBy, setSortBy] = useState<string>("recent");
  const { address: wallet } = useAccount();
  const [offers,setOffers] = useState<IndexedOffer[]>([]);
  const [history,setHistory] = useState<History>({});
  const [readingHistory,setReadingHistory] = useState(false);
  const [priceFilter, setPriceFilter] = useState("all");
  const [priceHistory, setPriceHistory] = useState<Array<{ date: string; price: string; event: string }>>([]);
  const [traitDistribution, setTraitDistribution] = useState<Array<{ traitType: string; value: string; count: number; percentage: number }>>([]);
  const [rarityRankings, setRarityRankings] = useState<Array<{ tokenId: string; rank: number; score: number }>>([]);
  const [statusFilter, setStatusFilter] = useState<"all" | "listed" | "not_listed" | "owned">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  let maxPriceWei: bigint | null = null;
  let maxPriceInvalid = false;
  if (maxPrice.trim()) {
    try { maxPriceWei = parseEther(maxPrice.trim()); if (maxPriceWei <= 0n) maxPriceInvalid = true; }
    catch { maxPriceInvalid = true; }
  }
  const sweepListings = [...allListings]
    .filter(listing => !listing.currency && !listing.legacy && listing.tokenType !== "ERC-1155" && BigInt(listing.price) > 0n)
    .filter(listing => !maxPriceInvalid && (maxPriceWei === null || BigInt(listing.price) <= maxPriceWei))
    .sort((a, b) => BigInt(a.price) < BigInt(b.price) ? -1 : BigInt(a.price) > BigInt(b.price) ? 1 : 0);
  const sweepCount = Math.min(Math.max(1, sweepQuantity), sweepListings.length);
  const sweepSelection = sweepListings.slice(0, sweepCount);
  const sweepTotal = sweepSelection.reduce((total, listing) => total + BigInt(listing.price), 0n);

  function addSweepToCart() {
    if (!collectionChainId || !sweepSelection.length) return;
    const key = `hoj-market-cart:${collectionChainId}`;
    try {
      const stored = JSON.parse(window.localStorage.getItem(key) ?? "[]") as unknown;
      const existing = Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
      for (const item of sweepSelection) saveCartPrice(key, item.id, item.price);
      window.localStorage.setItem(key, JSON.stringify([...new Set([...existing, ...sweepSelection.map(item => item.id)])]));
      window.location.assign("/cart");
    } catch {
      window.alert("Could not save this sweep to your cart. Please try again.");
    }
  }

  async function shareCollection() {
    const url = window.location.href;
    if (navigator.share) {
      try { await navigator.share({ title: collectionData?.name ?? "NFT collection", url }); }
      catch (error) { if ((error as Error).name !== "AbortError") console.error("Could not share collection", error); }
    } else {
      await navigator.clipboard.writeText(url);
      window.alert("Collection link copied.");
    }
  }

  useBrowseSnapshot("collection", {
    visibleItems, activeTab, viewMode, sortBy, priceFilter, statusFilter, searchQuery, showFilters, maxPrice,
  }, view => {
    setVisibleItems(view.visibleItems);
    setActiveTab(view.activeTab);
    setViewMode(view.viewMode);
    setSortBy(view.sortBy);
    setPriceFilter(view.priceFilter);
    setStatusFilter(view.statusFilter);
    setSearchQuery(view.searchQuery);
    setShowFilters(view.showFilters);
    setMaxPrice(view.maxPrice);
  });

  useEffect(() => {
    async function loadCollectionData() {
      try {
        const paramsValue = await params;
        const chainId = Number(paramsValue.chainId);
        setCollectionChainId(chainId as MarketplaceChainId);
        const contract = paramsValue.contract;
        setContractAddress(contract);
        setCurrency(getMarketplaceChain(chainId as MarketplaceChainId).currency);
        const fallbackName = isShibMagazine(chainId, contract) ? shibMagazine.name : `${contract.slice(0, 6)}…${contract.slice(-4)} collection`;

        console.log(`Loading collection data for contract ${contract} on chain ${chainId}`);

        // Load indexer data
        const sources=await Promise.allSettled(((chainId===5042||chainId===137)?[false,true]:[false]).map(async legacy=>{
          const response=await fetch(`/api/indexer?tokens=1&chainId=${chainId}${legacy?"&legacy=1":""}`);
          if(!response.ok)throw new Error("Marketplace index unavailable");
          const data=await response.json() as IndexerResponse;
          return {...data,listings:data.listings.map(item=>({...item,legacy}))};
        }));
        const available=sources.flatMap(result=>result.status==="fulfilled"?[result.value]:[]);
        const indexerData:IndexerResponse|null=available.length?{
          listings:available.flatMap(data=>data.listings),
          activity:available.flatMap(data=>data.activity),
          collections:available.flatMap(data=>data.collections??[]),
          sync:{caughtUp:available.length===((chainId===5042||chainId===137)?2:1)&&available.every(data=>data.sync?.caughtUp)},
          syncError:available.find(data=>data.syncError)?.syncError??null,
        }:null;

        if (indexerData) {
          const collectionListings = indexerData.listings.filter(
            (l: IndexedListing) => l.nftAddress.toLowerCase() === contract.toLowerCase()
          );
          setAllListings(collectionListings);
          const initialNfts: ListedNft[] = collectionListings.map(listing => ({
            listing, name: null, collection: null, description: null, externalUrl: null, traits: [],
            imageUrl: `/api/nft-image?${new URLSearchParams({chainId:String(chainId),contract:listing.nftAddress,tokenId:listing.tokenId})}`,
          }));
          setNfts(initialNfts);
          setCollectionData({name:fallbackName,description:null,banner:null,avatar:initialNfts[0]?.imageUrl??null,externalUrl:null,socialLinks:{},verified:false,creator:null,royaltyRecipient:null,royaltyPercentage:null,totalSupply:null,mintedDate:null,contractType:null,standard:null});
          setLoading(false);
          const collectionActivity = indexerData.activity.filter(
            (a: IndexedActivity) => a.nftAddress?.toLowerCase() === contract.toLowerCase()
          );

          console.log(`Found ${collectionListings.length} listings and ${collectionActivity.length} activity events`);

          setActivity(collectionActivity);
          setOffers(available.flatMap(data=>data.offers ?? []).filter(o=>o.nftAddress.toLowerCase()===contract.toLowerCase()));

          // Calculate collection stats
          setFloorComplete(Boolean(indexerData.sync?.caughtUp && !indexerData.syncError));
          const nativeListings = collectionListings.filter(item=>!item.currency);
          const floorPrice = nativeListings.length > 0
            ? nativeListings.reduce((min: bigint, l: IndexedListing) => {
                const price = BigInt(l.price);
                return price < min ? price : min;
              }, BigInt(nativeListings[0].price))
            : 0n;

          const totalVolume = collectionActivity
            .filter((a: IndexedActivity) => ["sold","offer_accepted"].includes(a.eventType) && a.price)
            .reduce((sum: bigint, a: IndexedActivity) => sum + BigInt(a.price || "0"), 0n);

          const totalSales = collectionActivity.filter((a: IndexedActivity) => ["sold","offer_accepted"].includes(a.eventType)).length;
          // Get unique owners from activity
          const uniqueOwners = new Set([
            ...collectionListings.map((l: IndexedListing) => l.seller.toLowerCase()),
            ...collectionActivity.map((a: IndexedActivity) => a.buyer?.toLowerCase()).filter(Boolean)
          ]);

          const indexedItems = new Set([
            ...collectionListings.map(item => item.tokenId),
            ...collectionActivity.flatMap(item => item.tokenId ? [item.tokenId] : []),
          ]).size;

          setStats({
            totalItems: indexedItems,
            totalOwners: uniqueOwners.size,
            totalVolume,
            floorPrice,
            listedItems: collectionListings.length,
            totalSales,
            averagePrice: totalSales > 0n ? totalVolume / BigInt(totalSales) : 0n,
            highestSale: collectionActivity
              .filter((a: IndexedActivity) => ["sold","offer_accepted"].includes(a.eventType) && a.price)
              .reduce((max: bigint, a: IndexedActivity) => {
                const price = BigInt(a.price || "0");
                return price > max ? price : max;
              }, 0n),
            createdDate: null,
            mintedPercentage: 100,
          });

          // Load NFT metadata for listed items
          const nftMetadata = await Promise.all(
            collectionListings.slice(0, 20).map(async (listing: IndexedListing, index: number) => {
              const initial = initialNfts[index];
              try {
                const res = await fetch(`/api/nft?contract=${listing.nftAddress}&tokenId=${listing.tokenId}&chainId=${chainId}`);
                if (!res.ok) return initial;
                const metadata = await res.json() as NftMetadata;
                const resolved = { ...initial, ...metadata, imageUrl: metadata.imageUrl ?? initial.imageUrl };
                setNfts(current => current.map(item => item.listing.id === listing.id && item.listing.legacy === listing.legacy ? resolved : item));
                return resolved;
              } catch { return initial; }
            })
          );
          const resolvedMetadata = nftMetadata.filter(Boolean) as ListedNft[];
          setNfts([...resolvedMetadata,...initialNfts.slice(20)]);
          const first = resolvedMetadata[0];
          setCollectionData({
            name: resolvedMetadata.find(item => item.collection?.trim())?.collection?.trim() || fallbackName,
            description: first?.description ?? null,
            banner: null,
            avatar: first?.imageUrl ?? null,
            externalUrl: first?.externalUrl ?? null,
            socialLinks: {},
            verified: false,
            creator: null,
            royaltyRecipient: null,
            royaltyPercentage: null,
            totalSupply: null,
            mintedDate: null,
            contractType: null,
            standard: null,
          });

          // Calculate price history from activity
          const priceHistoryData = collectionActivity
            .filter((a: IndexedActivity) => ["sold","offer_accepted"].includes(a.eventType) && a.price)
            .map((a: IndexedActivity) => ({
              date: new Date().toISOString(),
              price: a.price || "0",
              event: a.eventType,
            }))
            .slice(-50); // Last 50 sales
          setPriceHistory(priceHistoryData);

          // Calculate trait distribution
          const traitMap = new Map<string, Map<string, number>>();
          for (const nft of resolvedMetadata) {
            for (const trait of nft.traits) {
              if (!traitMap.has(trait.type)) {
                traitMap.set(trait.type, new Map());
              }
              const typeMap = traitMap.get(trait.type)!;
              typeMap.set(trait.value, (typeMap.get(trait.value) || 0) + 1);
            }
          }

          const traitDistributionData: Array<{ traitType: string; value: string; count: number; percentage: number }> = [];
          for (const [traitType, valueMap] of traitMap) {
            const total = valueMap.size;
            for (const [value, count] of valueMap) {
              traitDistributionData.push({
                traitType,
                value,
                count,
                percentage: (count / resolvedMetadata.length) * 100,
              });
            }
          }
          setTraitDistribution(traitDistributionData.sort((a, b) => b.count - a.count).slice(0, 20));
        }

        setLoading(false);
      } catch (error) {
        console.error("Failed to load collection data:", error);
        setLoading(false);
      }
    }

    loadCollectionData();
  }, [params]);

  const needsHistory = ["created","oldest","transfer"].includes(sortBy);
  useEffect(() => {
    setHistory({});
    setReadingHistory(false);
    if (!needsHistory || !collectionChainId || !contractAddress) return;
    const controller = new AbortController();
    setReadingHistory(true);
    void collectionHistory(getMarketplaceChain(collectionChainId).explorerApiUrl,contractAddress,controller.signal)
      .then(records => { if (!controller.signal.aborted) setHistory(records); })
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setReadingHistory(false); });
    return () => controller.abort();
  },[needsHistory,collectionChainId,contractAddress]);
  const order = collectionOrder(nfts,activity,offers,history,sortBy);
  const sortedNfts = nfts.filter(({listing}) => {
    const price = BigInt(listing.price);
    if (priceFilter === "low") return price < 100_000_000_000_000_000n;
    if (priceFilter === "medium") return price >= 100_000_000_000_000_000n && price <= 1_000_000_000_000_000_000n;
    if (priceFilter === "high") return price > 1_000_000_000_000_000_000n;
    return true;
  }).filter((nft) => {
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      return (nft.name?.toLowerCase().includes(query) || nft.listing.tokenId.includes(query) || nft.traits?.some(t => (t.type+" "+t.value).toLowerCase().includes(query)));
    }
    return true;
  }).filter(({listing}) => {
    if (statusFilter === "owned") return Boolean(wallet && listing.seller.toLowerCase() === wallet.toLowerCase());
    if (statusFilter === "listed") return BigInt(listing.price) > 0n;
    if (statusFilter === "not_listed") return BigInt(listing.price) === 0n;
    return true;
  }).sort(order.compare);

  return (
    <main className="royal-collection-page">
      {loading ? (
        <div className="royal-loading-grid">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="royal-skeleton-card" />
          ))}
        </div>
      ) : (
        <>
          {/* OpenSea-style Collection Header */}
          <section className="royal-collection-header opensea-style no-banner">
            <div className="royal-collection-header-content">
              <div className="royal-collection-avatar-row">
                <div className="royal-collection-avatar">
                  {collectionData?.avatar ? (
                    <img src={collectionData.avatar || ""} alt="Collection Avatar" />
                  ) : (
                    <div className="royal-avatar-placeholder">
                      <ImageIcon size={32} />
                    </div>
                  )}
                  {collectionData?.verified && (
                    <div className="royal-verified-badge">
                      <Check size={16} />
                    </div>
                  )}
                </div>
                <div className="royal-collection-name-section">
                  <h1>{collectionData?.name || "Unknown Collection"}</h1>
                  <div className="royal-collection-badges">
                    <span className="royal-badge">{stats?.totalItems || 0}</span>
                    {stats?.createdDate && <span className="royal-badge">{new Date(stats.createdDate).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }).toUpperCase()}</span>}
                    {collectionChainId && contractAddress && <CollectionContractStatus chainId={collectionChainId} contract={contractAddress} />}
                    {collectionData?.royaltyPercentage && <span className="royal-badge">{collectionData.royaltyPercentage}% CREATOR FEE</span>}
                  </div>
                </div>
              </div>
              <div className="royal-collection-actions-row">
                {collectionChainId && contractAddress && <>
                  <a className="royal-secondary-button" href={`${getMarketplaceChain(collectionChainId).explorerUrl}/token/${contractAddress}`} target="_blank" rel="noreferrer" aria-label="Check contract on explorer">Explorer ↗</a>
                  <NftReportLink chainId={collectionChainId} contract={contractAddress} compact />
                </>}
                {collectionChainId&&contractAddress&&<FollowCollection chainId={collectionChainId} contract={contractAddress} name={collectionData?.name}/>}
                <button className="royal-secondary-button" onClick={() => { void shareCollection(); }}>
                  <ExternalLink size={16} />
                  Share
                </button>
                {collectionData?.externalUrl && (
                  <a href={collectionData.externalUrl || ""} target="_blank" rel="noopener noreferrer" className="royal-secondary-button">
                    <ExternalLink size={16} />
                    Website
                  </a>
                )}
              </div>
            </div>
          </section>

          {/* OpenSea-style Stats Bar */}
          <section className="royal-collection-stats-bar opensea-style">
            <div className="royal-stat-item">
              <span className="royal-stat-label">FLOOR PRICE</span>
              <strong className="royal-stat-value">{stats && stats.floorPrice > 0n ? formatEther(stats.floorPrice) : "—"} {currency}{stats&&stats.floorPrice>0n&&<UsdEstimate wei={stats.floorPrice} currency={currency}/>}</strong>
            </div>
            <div className="royal-stat-item">
              <span className="royal-stat-label">Listed</span>
              <strong className="royal-stat-value">{stats?.listedItems ?? 0}</strong>
            </div>
            <div className="royal-stat-item">
              <span className="royal-stat-label">Indexed volume</span>
              <strong className="royal-stat-value">{stats?.totalVolume ? formatEther(stats.totalVolume) : "—"} {currency}</strong>
            </div>
            <div className="royal-stat-item">
              <span className="royal-stat-label">Indexed sales</span>
              <strong className="royal-stat-value">{stats?.totalSales ?? 0}</strong>
            </div>
          </section>

          {/* Collection Tabs */}
          <section className="royal-collection-tabs opensea-style">
            <button className={activeTab === "explore" ? "active" : ""} onClick={() => setActiveTab("explore")}>
              Explore
            </button>
            <button className={activeTab === "items" ? "active" : ""} onClick={() => setActiveTab("items")}>
              Items
            </button>
            <button className={activeTab === "offers" ? "active" : ""} onClick={() => setActiveTab("offers")}>
              Offers
            </button>
            <button className={activeTab === "holders" ? "active" : ""} onClick={() => setActiveTab("holders")}>
              Holders
            </button>
            <button className={activeTab === "traits" ? "active" : ""} onClick={() => setActiveTab("traits")}>
              Traits
            </button>
            <button className={activeTab === "activity" ? "active" : ""} onClick={() => setActiveTab("activity")}>
              Activity
            </button>
            <button className={activeTab === "analytics" ? "active" : ""} onClick={() => setActiveTab("analytics")}>
              Analytics
            </button>
            <button className={activeTab === "details" ? "active" : ""} onClick={() => setActiveTab("details")}>
              About
            </button>
          </section>

          {/* Main Content Area with Sidebar */}
          <section className="royal-collection-main-layout">
            {/* Sidebar Filters */}
            <aside className="royal-collection-sidebar">
              <div className="royal-filter-section">
                <h3>Status</h3>
                <div className="royal-filter-buttons">
                  <button className={statusFilter === "all" ? "active" : ""} onClick={() => setStatusFilter("all")}>
                    All
                  </button>
                  <button className={statusFilter === "listed" ? "active" : ""} onClick={() => setStatusFilter("listed")}>
                    Listed
                  </button>
                  <button className={statusFilter === "not_listed" ? "active" : ""} onClick={() => setStatusFilter("not_listed")}>
                    Not Listed
                  </button>
                  <button className={statusFilter === "owned" ? "active" : ""} onClick={() => setStatusFilter("owned")}>
                    Owned by you
                  </button>
                </div>
              </div>

              <div className="royal-filter-section">
                <h3>Rarity</h3>
                <select className="royal-filter-select">
                  <option>All Rarities</option>
                  <option>Common</option>
                  <option>Rare</option>
                  <option>Epic</option>
                  <option>Legendary</option>
                </select>
              </div>

              <div className="royal-filter-section">
                <h3>Price</h3>
                <select className="royal-filter-select">
                  <option>All Prices</option>
                  <option>Under 0.1</option>
                  <option>0.1 - 1</option>
                  <option>1 - 10</option>
                  <option>Over 10</option>
                </select>
              </div>

              <div className="royal-filter-section">
                <h3>Marketplaces</h3>
                <select className="royal-filter-select">
                  <option>All Marketplaces</option>
                  <option>House of Joshi</option>
                </select>
              </div>
            </aside>

            {/* Main Content */}
            <div className="royal-collection-content-area">
              {/* Search and Filter Bar */}
              {activeTab === "items" && <><div className="royal-collection-toolbar">
                <div className="royal-search-bar">
                  <Search size={16} />
                  <input
                    type="text"
                    placeholder="Search items or traits"
                    aria-label="Search collection items"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
                <div className="royal-toolbar-actions">
                  <select className="royal-sort-select" aria-label="Sort collection items" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                    {Object.entries(collectionSorts).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <div className="royal-view-toggle" role="group" aria-label="Item layout">
                    <button type="button" aria-label="Grid view" aria-pressed={viewMode === "grid"} className={viewMode === "grid" ? "active" : ""} onClick={() => setViewMode("grid")}>
                      <Grid3X3 size={16} />
                    </button>
                    <button type="button" aria-label="List view" aria-pressed={viewMode === "list"} className={viewMode === "list" ? "active" : ""} onClick={() => setViewMode("list")}>
                      <List size={16} />
                    </button>
                  </div>
                  <button type="button" className="royal-insights-button" onClick={() => setActiveTab("analytics")}>
                    <Activity size={16} />
                    Insights
                  </button>
                </div>
              </div>

              {/* Item Count */}
              <div className="royal-item-count">
                {readingHistory ? <small role="status">Loading explorer history…</small> : <>
                  {["rare","common"].includes(sortBy) && <small>Rarity estimated from loaded traits.</small>}
                  {order.missing > 0 && <small role="status">{order.missing === nfts.length ? "No ranking data available for this sort." : "Items with missing data appear last."}</small>}
                </>}
                <strong>{sortedNfts.length} {sortedNfts.length === 1 ? "listing" : "listings"}</strong>
              </div>

              </>}

              {/* Sweep Floor Section */}
              {activeTab === "items" && allListings.some(listing => !listing.currency && !listing.legacy && listing.tokenType !== "ERC-1155" && BigInt(listing.price) > 0n) && (
                <details className="royal-sweep-floor opensea-style">
                  <summary>Sweep floor</summary>
                  <p>Select the lowest priced listings to review in your cart.</p>
                  <div className="royal-sweep-controls">
                    <div className="royal-sweep-input-group">
                      <label htmlFor="sweep-quantity">Quantity</label>
                      <input
                        id="sweep-quantity"
                        type="number"
                        min={1}
                        max={Math.max(1, sweepListings.length)}
                        value={sweepQuantity}
                        onChange={event => setSweepQuantity(Math.min(Math.max(1, sweepListings.length), Math.max(1, Number(event.target.value) || 1)))}
                      />
                    </div>
                    <div className="royal-sweep-input-group">
                      <label htmlFor="sweep-max-price">Max price per item</label>
                      <input
                        id="sweep-max-price"
                        type="number"
                        min="0"
                        step="any"
                        placeholder={currency}
                        value={maxPrice}
                        onChange={(e) => setMaxPrice(e.target.value)}
                      />
                    </div>
                    <div className="royal-sweep-total" role="status"><span>{sweepSelection.length} selected · total</span><strong>{formatEther(sweepTotal)} {currency}</strong></div>
                    <div className="royal-sweep-actions"><button className="royal-primary-button" disabled={!sweepSelection.length || maxPriceInvalid} onClick={addSweepToCart}><ShoppingCart size={16}/> Review in cart</button></div>
                  </div>
                  {sweepSelection.length > 0 && <details className="royal-sweep-selection">
                    <summary>Selected NFTs</summary>
                    <ul>{sweepSelection.map(item => <li key={item.id}>
                      <Link href={`/nft/${collectionChainId}/${item.nftAddress}/${item.tokenId}`}>NFT #{item.tokenId}</Link>
                      {" · "}{formatEther(BigInt(item.price))} {currency}
                    </li>)}</ul>
                  </details>}
                  {maxPriceInvalid && <small>Enter a valid price greater than zero.</small>}
                  {!maxPriceInvalid && maxPrice.trim() && !sweepSelection.length && <small>No active listings match that price.</small>}
                  {!floorComplete && <small>Listings are still syncing; review current prices in the cart before buying.</small>}
                </details>
              )}

              {/* Collection Content */}
              <div className="royal-collection-tab-content">
                {activeTab === "items" && (<>
                  <div className={`royal-nft-grid ${viewMode}`}>
                    {sortedNfts.length > 0 ? (
                      sortedNfts.slice(0,visibleItems).map((nft) => {
                        const listing = nft.listing;
                        const chain = getMarketplaceChain(listing.chainId);
                        const lastSale = activity.find(a => a.tokenId === listing.tokenId && ["sold", "offer_accepted"].includes(a.eventType));
                        return (
                          <div className="nft-card-with-action" key={`${listing.id}:${listing.legacy?"legacy":"current"}`}>
                          <Link
                            href={`/nft/${listing.chainId}/${listing.nftAddress}/${listing.tokenId}${listing.legacy?"?legacy=1":""}`}
                            className="royal-nft-card opensea-style"
                          >
                            <div className="royal-nft-image">
                              {nft.videoUrl ? <NftCardVideo src={nft.videoUrl} poster={nft.imageUrl} label={nftDisplayName(nft.name, nft.collection || collectionData?.name, listing.tokenId)} /> :
                                nft.imageUrl ? <img src={nft.imageUrl} loading="lazy" decoding="async" alt={nftDisplayName(nft.name, nft.collection || collectionData?.name, listing.tokenId)} /> :
                                <ImageIcon size={32} aria-hidden="true" />}
                            </div>
                            <div className="royal-nft-details">
                              <div className="royal-nft-header">
                                <strong>{nftDisplayName(nft.name, nft.collection || collectionData?.name, listing.tokenId)}</strong>
                              </div>
                              <div className="royal-nft-price">
                                <span>{formatEther(BigInt(listing.price))} {listing.currency ?? chain.currency}<UsdEstimate wei={listing.price} currency={listing.currency ?? chain.currency}/></span>
                              </div>
                              {lastSale && (
                                <div className="royal-nft-last-sale">
                                  <small>Last sale {formatEther(BigInt(lastSale.price || "0"))} {chain.currency}</small>
                                </div>
                              )}
                            </div>
                          </Link>
                          {nft.imageUrl && !nft.videoUrl && <button type="button" className="collection-expand-art" aria-label={`Expand artwork for token ${listing.tokenId}`} onClick={() => setLightboxImage(nft.imageUrl)}>
                            <Maximize2 size={15} aria-hidden="true" />
                          </button>}
                          {BigInt(listing.price)>0n&&<Link className="nft-card-buy-now" href={`/nft/${listing.chainId}/${listing.nftAddress}/${listing.tokenId}${listing.legacy?"?legacy=1":""}`}>Buy now <ShoppingCart size={15}/></Link>}
                          </div>
                        );
                      })
                    ) : (
                      <div className="royal-empty-state">
                        <ImageIcon size={48} />
                        <h2>No items listed</h2>
                        <p>This collection has no items currently listed for sale.</p>
                      </div>
                    )}
                  </div>
                  {sortedNfts.length>visibleItems&&<button type="button" className="royal-view-all" onClick={()=>setVisibleItems(count=>count+20)}>Show more NFTs ({Math.min(visibleItems,sortedNfts.length)} of {sortedNfts.length})</button>}
                </>)}

                {activeTab === "activity" && (
                  <div className="royal-activity-timeline">
                    {activity.length > 0 ? (
                      activity.map((item) => {
                        const chain = getMarketplaceChain(item.chainId);
                        return (
                          <div key={item.id} className="royal-activity-item">
                            <div className="royal-activity-icon">
                              {item.eventType === "sold" && <TrendingUp size={16} />}
                              {item.eventType === "listed" && <Activity size={16} />}
                              {item.eventType === "canceled" && <Clock size={16} />}
                            </div>
                            <div className="royal-activity-content">
                              <span className="royal-activity-type">{item.eventType.toUpperCase()}</span>
                              <p>#{item.tokenId} • {item.price ? `${formatEther(BigInt(item.price))} ${chain.currency}` : "—"}</p>
                            </div>
                            <div className="royal-activity-time">
                              <small>Block {item.blockNumber}</small>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="royal-empty-state">
                        <Activity size={64} />
                        <h2>No activity yet</h2>
                        <p>This collection has no recorded activity.</p>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "analytics" && (
                  <div className="royal-analytics-dashboard">
                    <div className="royal-analytics-card">
                      <h3>Volume Chart</h3>
                      <p>Volume tracking coming soon</p>
                    </div>
                    <div className="royal-analytics-card">
                      <h3>Price Distribution</h3>
                      <p>Price analytics coming soon</p>
                    </div>
                    <div className="royal-analytics-card">
                      <h3>Rarity Rankings</h3>
                      <p>Rarity analysis coming soon</p>
                    </div>
                  </div>
                )}

                {activeTab === "offers" && (
                  <div className="royal-empty-state">
                    <Heart size={64} />
                    <h2>No offers yet</h2>
                    <p>Offers on this collection will appear here.</p>
                  </div>
                )}

                {activeTab === "holders" && (
                  <div className="royal-empty-state">
                    <Users size={64} />
                    <h2>Holder information coming soon</h2>
                    <p>Unique holder statistics will appear here.</p>
                  </div>
                )}

                {activeTab === "explore" && (
                  <div className="royal-empty-state">
                    <Activity size={64} />
                    <h2>Explore coming soon</h2>
                    <p>Collection exploration features will appear here.</p>
                  </div>
                )}

                {activeTab === "details" && (
                  <div className="royal-collection-details-tab">
                    <div className="royal-details-section">
                      <h3>About Collection</h3>
                      <p>{collectionData?.description || "No description available for this collection."}</p>
                    </div>

                    {collectionData?.externalUrl && (
                      <div className="royal-details-section">
                        <h3>Website</h3>
                        <a href={collectionData.externalUrl || ""} target="_blank" rel="noopener noreferrer">
                          {collectionData.externalUrl} <ExternalLink size={14} />
                        </a>
                      </div>
                    )}

                    <div className="royal-details-section">
                      <h3>Contract Information</h3>
                      <div className="royal-contract-info">
                        <div>
                          <span>Contract Address</span>
                          <code>{contractAddress || "Loading..."}</code>
                        </div>
                        <div>
                          <span>Token Standard</span>
                          <strong>{collectionData?.standard || "ERC-721"}</strong>
                        </div>
                        <div>
                          <span>Chain</span>
                          <strong>{getMarketplaceChain(collectionChainId || 109).name}</strong>
                        </div>
                        {collectionData?.creator && (
                          <div>
                            <span>Creator</span>
                            <code>{collectionData?.creator}</code>
                          </div>
                        )}
                        {collectionData?.royaltyPercentage !== null && (
                          <div>
                            <span>Royalty</span>
                            <strong>{collectionData?.royaltyPercentage}%</strong>
                          </div>
                        )}
                        {collectionData?.totalSupply !== null && (
                          <div>
                            <span>Total Supply</span>
                            <strong>{collectionData?.totalSupply?.toLocaleString() || "—"}</strong>
                          </div>
                        )}
                        {collectionData?.mintedDate && (
                          <div>
                            <span>Minted Date</span>
                            <strong>{new Date(collectionData.mintedDate || "").toLocaleDateString()}</strong>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="royal-details-section">
                      <h3>Links</h3>
                      <div className="royal-social-links">
                        {contractAddress && (
                          <a href={`${getMarketplaceChain(collectionChainId || 109).explorerUrl}/token/${contractAddress}`} target="_blank" rel="noopener noreferrer">
                            <ExternalLink size={14} /> View on Explorer
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === "traits" && (
                  <div className="royal-traits-tab">
                    {traitDistribution.length > 0 ? (
                      <div className="royal-traits-distribution">
                        <h3>Trait Distribution</h3>
                        <p>Most common traits in this collection based on listed items.</p>
                        <div className="royal-traits-grid">
                          {traitDistribution.map((trait, index) => (
                            <div key={index} className="royal-trait-card">
                              <div className="royal-trait-header">
                                <span>{trait.traitType}</span>
                                <strong>{trait.value}</strong>
                              </div>
                              <div className="royal-trait-stats">
                                <span>{trait.count} NFTs</span>
                                <strong>{trait.percentage.toFixed(1)}%</strong>
                              </div>
                              <div className="royal-trait-bar">
                                <div style={{ width: `${trait.percentage}%` }} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="royal-empty-state">
                        <Activity size={64} />
                        <h2>No trait data available</h2>
                        <p>Trait information will appear when NFTs with metadata are listed.</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        </>
      )}
      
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
    </main>
  );
}
