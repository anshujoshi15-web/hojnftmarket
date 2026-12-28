"use client";

import { nftDisplayName } from "@/lib/nft-display-name";
import { isShibMagazine, shibMagazine } from "@/lib/shib-magazine";
import { useCardMetadata } from "../components/nft-card-metadata";

import { WalletOffers } from "../components/offers-panel";

import { Sparkles, Wallet, TrendingUp, Activity, Gift, ExternalLink, ImageIcon, ArrowUpRight, Mail, Bell, Search, Grid2X2, LayoutGrid, SlidersHorizontal } from "lucide-react";
import { useAccount, useChainId, useReadContract } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useState, useEffect, useRef } from "react";
import { marketplaceAbi } from "@/lib/marketplace-abi";
import { formatEther, type Address } from "viem";
import Link from "next/link";
import { getMarketplaceChain, isMarketplaceChainId, isMarketplaceLive, marketplaceChains, transactionUrl, type MarketplaceChainId } from "@/lib/marketplace-chains";
import { MARKETPLACE_REFRESH_INTERVAL, onMarketplaceUpdate } from "@/lib/marketplace-refresh";
import { ProfileListingFlow } from "../components/profile-listing-flow";
import { ProfileEditionListingFlow } from "../components/profile-edition-listing-flow";
import { UsdEstimate } from "../components/usd-estimate";
import { matchesNftQuery } from "@/lib/nft-search";
import { useBrowseSnapshot } from "../components/browse-history";
import { ProfileImages } from "../components/profile-images";
import { ProfileWalletIdentity } from "../components/profile-wallet-identity";
import { NftCardVideo } from "../components/nft-card-video";

type WalletNft = {
  contractAddress: string;
  tokenId: string;
  tokenType?: string;
  quantity?: string;
  name: string | null;
  collection: string | null;
  imageUrl: string | null;
  videoUrl?: string | null;
  description: string | null;
  externalUrl: string | null;
  explorerUrl?: string;
  traits: Array<{ type: string; value: string }>;
  chainId?: number;
};
const isEditionNft = (nft: WalletNft) => ["ERC1155", "CRC1155"].includes((nft.tokenType ?? "ERC-721").toUpperCase().replace(/[^A-Z0-9]/g, ""));

type IndexedListing = {
  id: string;
  chainId: MarketplaceChainId;
  nftAddress: `0x${string}`;
  tokenId: string;
  seller: `0x${string}`;
  price: string;
  transactionHash: `0x${string}`;
  createdBlock: number;
  updatedBlock: number;
  legacy: boolean;
  tokenType?: "ERC-721" | "ERC-1155";
  currency?: "WETH";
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

type ListingQuote = { id: string; legacy: boolean; listings: IndexedListing[]; checkedAt: number };

type IndexerResponse = {
  lastPrices?: import("@/lib/saved-prices").SavedPrice[];
  listings: IndexedListing[];
  activity: IndexedActivity[];
  configured?: boolean;
  stale?: boolean;
  sync?: { caughtUp: boolean } | null;
  syncError?: string | null;
};

const PROFILE_PAGE_SIZE = 24;
const profileListingKey = (chainId: number, contract: string, tokenId: string) =>
  `${chainId}:${contract.toLowerCase()}:${tokenId}`;
const profileListingHref = (chainId: number, contract: string, tokenId: string, legacy = false) =>
  `/nft/${chainId}/${contract}/${tokenId}?from=profile${legacy ? "&manage=1" : ""}`;

type WalletNftResponse = {
  complete?: boolean;
  coverage?: "indexed-collections";
  nfts?: WalletNft[];
  error?: string;
  warnings?: string[];
  explorerAddressUrl?: string;
};

type ExplorerFallback = {
  chainId: MarketplaceChainId;
  chainName: string;
  url: string;
  reason: string;
};

function NftArtwork({ imageUrl, videoUrl, name }: { imageUrl: string | null; videoUrl?: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  
  const handleError = () => {
    console.error(`Failed to load image for ${name}:`, imageUrl);
    setFailed(true);
  };
  
  return <div className="royal-nft-image">
    {videoUrl && !failed
      ? <NftCardVideo src={videoUrl} poster={imageUrl} label={name} onError={handleError} />
      : imageUrl && !failed
      ? <img src={imageUrl} alt={name} loading="lazy" onError={handleError} />
      : <div className="royal-nft-artwork-fallback"><ImageIcon size={30} aria-hidden="true" /><span>Artwork unavailable</span></div>}
  </div>;
}

function ProfileBalance({ chainId, owner }: { chainId: MarketplaceChainId; owner: Address }) {
  const chain = marketplaceChains[chainId];
  const balance = useReadContract({
    address: chain.marketplaceAddress as Address,
    abi: marketplaceAbi,
    functionName: "getProceeds",
    args: [owner],
    chainId,
    query: { refetchInterval: 30_000 },
  });
  return <li>{chain.name} <strong>{balance.isError ? "Unavailable" : balance.data === undefined ? "Checking…" : `${formatEther(balance.data)} ${chain.currency}`}</strong></li>;
}

function shortContract(contract: string) {
  return `${contract.slice(0, 6)}…${contract.slice(-4)}`;
}

function ProfileNftTitle({ chainId, contract, tokenId, name, collection, preview }: {
  chainId: number;
  contract: string;
  tokenId: string;
  name?: string | null;
  collection?: string | null;
  preview?: boolean;
}) {
  const originalName = name?.trim();
  const { ref, metadata, loaded } = useCardMetadata({ chainId, nftAddress: contract, tokenId }, !originalName);
  const resolvedName = originalName || metadata?.name;
  const resolvedCollection = collection?.trim() || metadata?.collection;
  const title = resolvedName || resolvedCollection || loaded
    ? nftDisplayName(resolvedName, resolvedCollection, tokenId)
    : "Loading NFT name…";
  return <div ref={ref}>{preview ? <h2 id="aura-profile-preview-title">{title}</h2> : <h3>{title}</h3>}</div>;
}

export default function ProfilePage() {
  const { address } = useAccount();
  return <WalletProfile key={address?.toLowerCase() ?? "disconnected"} address={address}/>;
}

function WalletProfile({ address }: { address: Address | undefined }) {
  const walletChainId = useChainId();
  const [activeTab, setActiveTab] = useState<"portfolio" | "listings" | "offers" | "created" | "activity" | "notifications">("portfolio");
  const [statusFilter, setStatusFilter] = useState<"all" | "listed" | "not-listed">("all");
  const [nftQuery,setNftQuery]=useState("");
  const [proceedsOpen, setProceedsOpen] = useState(false);
  const [holdingsError, setHoldingsError] = useState(false);
  const [preview, setPreview] = useState<WalletNft | null>(null);
  const [collectionView, setCollectionView] = useState(false);
  const [offerAttention, setOfferAttention] = useState<{ owner: string; count: number }>();
  useEffect(() => {
    if (!address) return;
    const controller = new AbortController();
    async function loadOffers(owner: string) {
      const results = await Promise.allSettled(Object.values(marketplaceChains).filter(chain => chain.marketplaceStatus === "live").map(async chain => {
        const response = await fetch(`/api/offers?chainId=${chain.id}&wallet=${owner}`, {signal: controller.signal});
        if (!response.ok) return 0;
        const { offers, now } = await response.json() as { now: number; offers: { owner?: string; buyer: string; expiresAt: number }[] };
        return offers.filter(offer => offer.owner?.toLowerCase() === owner.toLowerCase() && offer.buyer.toLowerCase() !== owner.toLowerCase() && offer.expiresAt > now).length;
      }));
      if (!controller.signal.aborted) setOfferAttention({owner, count: results.reduce((sum, result) => sum + (result.status === "fulfilled" ? result.value : 0), 0)});
    }
    void loadOffers(address);
    const timer = window.setInterval(() => void loadOffers(address), 60_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [address]);
  const [density,setDensity]=useState<"compact"|"comfortable">("compact");
  const [profileFilters,setProfileFilters]=useState(false);
  const [collectionFilter,setCollectionFilter]=useState("all");
  const [missingContract,setMissingContract]=useState("");
  const [missingTokenId,setMissingTokenId]=useState("");
  const [missingNftError,setMissingNftError]=useState("");
  const [missingNetwork, setMissingNetwork] = useState<25 | 109 | 5042>(109);
  const [verifyingMissingNft,setVerifyingMissingNft]=useState(false);
  const [walletNfts, setWalletNfts] = useState<WalletNft[]>([]);
  const [bulkSelection, setBulkSelection] = useState<{chainId:MarketplaceChainId;collection:string;tokenIds:string[]}|null>(null);
  useEffect(()=>{queueMicrotask(()=>setBulkSelection(null));},[address]);
  const [savedAsks,setSavedAsks]=useState<import("@/lib/saved-prices").SavedPrice[]>([]);
  const [indexedListings, setListings] = useState<IndexedListing[]>([]);
  const [priceQuotes, setPriceQuotes] = useState<Record<string, ListingQuote>>({});
  const refreshPrices = useRef<() => void>(() => {});
  const [visibleCards, setVisibleCards] = useState<{ scope: string; count: number }>({ scope: "", count: PROFILE_PAGE_SIZE });
  const [listingFeeds, setListingFeeds] = useState<Partial<Record<number, "loading" | "ready" | "partial">>>({});
  const [activity, setActivity] = useState<IndexedActivity[]>([]);
  const [activityFilter, setActivityFilter] = useState<"all"|IndexedActivity["eventType"]>("all");
  const [activityLimit, setActivityLimit] = useState(30);
  const [loading, setLoading] = useState(false);
  const [selectedChain, setSelectedChain] = useState<MarketplaceChainId | "all" | "wallet" | "pick">("pick");
  const [networkSelectionReady,setNetworkSelectionReady]=useState(false);
  const [explorerFallbacks, setExplorerFallbacks] = useState<ExplorerFallback[]>([]);
  const [indexedCoverage, setIndexedCoverage] = useState<string[]>([]);
  const [retry, setRetry] = useState(0);
  const [notificationSettings, setNotificationSettings] = useState({
    email: "",
    emailEnabled: false,
    salesEnabled: true,
    offersEnabled: true
  });

  useEffect(()=>{
    let saved:MarketplaceChainId | "all" | "wallet" | "pick"="all";
    try{
      const value=window.localStorage.getItem("aura-profile-network");
      if(value==="all"||value==="wallet")saved=value;
      else if(value&&isMarketplaceChainId(Number(value)))saved=Number(value) as MarketplaceChainId;
    }catch{/* Use the connected network when storage is unavailable. */}
    queueMicrotask(()=>{setSelectedChain(saved);setNetworkSelectionReady(true);});
  },[]);

  useBrowseSnapshot(`profile:${address?.toLowerCase()}`, {
    activeTab, statusFilter, nftQuery, collectionView, collectionFilter, profileFilters, density, selectedChain, visibleCards,
  }, view => {
    setActiveTab(view.activeTab);
    setStatusFilter(view.statusFilter);
    setNftQuery(view.nftQuery);
    setCollectionView(view.collectionView);
    setCollectionFilter(view.collectionFilter);
    setProfileFilters(view.profileFilters);
    setDensity(view.density);
    setSelectedChain(view.selectedChain);
    setVisibleCards(view.visibleCards);
  });

  function chooseNetwork(value:string){
    const selected=value==="all"||value==="wallet"||value==="pick"?value:Number(value) as MarketplaceChainId;
    if(typeof selected==="number"&&!isMarketplaceChainId(selected))return;
    setSelectedChain(selected);
    try{window.localStorage.setItem("aura-profile-network",String(selected));}catch{/* Navigation still works without storage. */}
  }

  useEffect(() => {
    if (!address||!networkSelectionReady) return;
    if(selectedChain==="pick"){
      queueMicrotask(()=>{setWalletNfts([]);setExplorerFallbacks([]);setIndexedCoverage([]);setLoading(false);});
      return;
    }
    let active = true;
    const controller = new AbortController();
    
    async function loadWalletData() {
      if (!address) return;
      
      setLoading(true);
      setHoldingsError(false);
      setWalletNfts([]);
      setExplorerFallbacks([]);
      setIndexedCoverage([]);
      try {
        // Load notification settings
        try {
          const settingsKey = `hoj:notification-settings:${address.toLowerCase()}`;
          const storedSettings = localStorage.getItem(settingsKey);
          if (storedSettings) {
            setNotificationSettings(JSON.parse(storedSettings));
          }
        } catch (error) {
          console.error("Failed to load notification settings:", error);
        }
        // Show holdings across networks by default, with Shibarium first.
        let chainIds: MarketplaceChainId[] = [];
        if (selectedChain === "all") {
          // Load Shibarium first, then other chains
          const allChains = Object.keys(marketplaceChains).map(Number) as MarketplaceChainId[];
          const shibariumChain = allChains.find(id => id === 109);
          const otherChains = allChains.filter(id => id !== 109);
          chainIds = shibariumChain ? [shibariumChain, ...otherChains] : allChains;
        } else if (selectedChain === "wallet") {
          chainIds = walletChainId in marketplaceChains ? [walletChainId as MarketplaceChainId] : [109];
        } else if(typeof selectedChain==="number") {
          chainIds = [selectedChain];
        }

        const allNfts: WalletNft[] = [];
        const failedExplorers: ExplorerFallback[] = [];
        const limitedSources:string[]=[];
        function collectHoldings(result: PromiseSettledResult<WalletNftResponse>, chainId: MarketplaceChainId) {
          if (result.status === "fulfilled" && result.value) {
            const data = result.value as WalletNftResponse;
            if (data.nfts && data.nfts.length > 0) {
              // Add chainId to each NFT from the response
              allNfts.push(...data.nfts.map(nft => ({ ...nft, chainId })));
            }
            if(data.coverage==="indexed-collections"){
              limitedSources.push(getMarketplaceChain(chainId).name);
            }else if (data.complete === false || data.error) {
              const reason=data.error??data.warnings?.join("; ")??"The NFT provider could not verify the full wallet history.";
              failedExplorers.push({
                chainId,
                chainName: getMarketplaceChain(chainId).name,
                url: data.explorerAddressUrl ?? `${getMarketplaceChain(chainId).explorerUrl}/address/${address}`,
                reason,
              });
            }
          } else if (result.status === "rejected") {
            console.error(`Failed to load NFTs from chain ${chainId}:`, result.reason);
            failedExplorers.push({
              chainId,
              chainName: getMarketplaceChain(chainId).name,
              url: `${getMarketplaceChain(chainId).explorerUrl}/address/${address}`,
              reason: "The network request failed. Retry this network or use its explorer while the provider recovers.",
            });
          }
        }

        let visiblePreview: WalletNft[] = [];
        for (let offset = 0; offset < chainIds.length; offset += 3) {
          await Promise.all(chainIds.slice(offset, offset + 3).map(async chainId => {
            const url = `/api/wallet-nfts?owner=${encodeURIComponent(address)}&chainId=${chainId}&view=compact`;
            const request = async (requestUrl: string, timeoutMs: number) => {
              const response = await fetch(requestUrl, {
                signal: AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]),
              });
              const data = await response.json() as WalletNftResponse;
              if (!response.ok && !data.error) throw new Error(`Holdings service returned ${response.status}.`);
              return data;
            };
            let previewNfts: WalletNft[] = [];
            let finished = false;
            const preview = chainId === 109
              ? request(`${url}&preview=1`, 8_000).then(data => {
                if (!active || finished || !data.nfts?.length) return;
                previewNfts = data.nfts.map(nft => ({ ...nft, chainId }));
                visiblePreview = previewNfts;
                setWalletNfts([...allNfts, ...visiblePreview]);
              }).catch(() => {})
              : Promise.resolve();
            const [result] = await Promise.allSettled([request(url, chainId === 109 ? 60_000 : 30_000)]);
            finished = true;
            await preview;
            if (!active) return;
            collectHoldings(result, chainId);
            if (result.status === "rejected" || result.value.complete === false) {
              const known = new Set(allNfts.filter(nft => nft.chainId === chainId)
                .map(nft => `${nft.contractAddress.toLowerCase()}:${nft.tokenId}`));
              allNfts.push(...previewNfts.filter(nft => !known.has(`${nft.contractAddress.toLowerCase()}:${nft.tokenId}`)));
            }
            if (chainId === 109) visiblePreview = [];
            setWalletNfts([...allNfts, ...visiblePreview]);
            setExplorerFallbacks([...failedExplorers]);
            setIndexedCoverage([...limitedSources]);
          }));
          if (!active) return;
        }

        for (const manualChainId of [25, 109, 5042] as const) {
          if (!chainIds.includes(manualChainId)) continue;
          try {
            const saved = JSON.parse(localStorage.getItem(`hoj:${getMarketplaceChain(manualChainId).slug}-nfts:${address.toLowerCase()}`) ?? "[]") as Array<{contract:string;tokenId:string}>;
            if (Array.isArray(saved)) {
              const verified = await Promise.allSettled(saved.slice(0, 50).map(async item => {
                const params = new URLSearchParams({ owner: address, chainId: String(manualChainId), contract: item.contract, tokenId: item.tokenId });
                const response = await fetch(`/api/wallet-nfts/verify?${params}`, { signal: controller.signal });
                if (!response.ok) return null;
                return (await response.json() as {nft:WalletNft}).nft;
              }));
              for (const result of verified) {
                if (result.status !== "fulfilled" || !result.value) continue;
                const nft = result.value;
                const index = allNfts.findIndex(item => item.chainId === manualChainId && item.contractAddress.toLowerCase() === nft.contractAddress.toLowerCase() && item.tokenId === nft.tokenId);
                if (index < 0) allNfts.push(nft);
                else allNfts[index] = { ...nft, ...allNfts[index], quantity: nft.quantity };
              }
            }
          } catch { /* Provider holdings still display if saved NFT verification fails. */ }
        }
        if (!active) return;

        setWalletNfts(allNfts);
        setExplorerFallbacks(failedExplorers);
        setIndexedCoverage(limitedSources);
        setLoading(false);

      } catch (error) {
        if (active) {
          setWalletNfts([]);
          setHoldingsError(true);
          console.error("Failed to load wallet data:", error);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadWalletData();
    return () => { active = false; controller.abort(); };
  }, [address, selectedChain, walletChainId, retry, networkSelectionReady]);

  useEffect(() => {
    if (!address || !networkSelectionReady || selectedChain === "pick") {
      queueMicrotask(() => { setSavedAsks([]); setListings([]); setActivity([]); setListingFeeds({}); });
      return;
    }

    const wallet = address.toLowerCase();
    const controller = new AbortController();
    const chainIds = selectedChain === "all"
      ? Object.values(marketplaceChains).map(chain => chain.id)
      : [selectedChain === "wallet" ? (isMarketplaceChainId(walletChainId) ? walletChainId : 109) : selectedChain];
    const liveIds = chainIds.filter(isMarketplaceLive);
    const responses = new Map<string, IndexerResponse>();
    const pending = new Set<MarketplaceChainId>();
    const refreshAgain = new Set<MarketplaceChainId>();

    function publish() {
      const all = [...responses.values()];
      setSavedAsks(all.flatMap(data=>data.lastPrices??[]).filter(item=>item.seller.toLowerCase()===wallet));
      setListings(all.flatMap(data => data.stale ? [] : data.listings).filter(item => item.seller.toLowerCase() === wallet));
      setActivity([...new Map(all.flatMap(data => data.activity)
        .filter(item => item.seller?.toLowerCase() === wallet || item.buyer?.toLowerCase() === wallet)
        .map(item => [`${item.chainId}:${item.id}`, item])).values()]
        .sort((a, b) => b.blockNumber - a.blockNumber || b.logIndex - a.logIndex));
    }

    async function refreshNetwork(chainId: MarketplaceChainId, fresh = false) {
      if (pending.has(chainId)) { if (fresh) refreshAgain.add(chainId); return; }
      pending.add(chainId);
      const complete = await Promise.all([false, true].map(async legacy => {
        const key = `${chainId}:${legacy}`;
        try {
          const response = await fetch(`/api/indexer?tokens=1&view=profile&chainId=${chainId}${legacy ? "&legacy=1" : ""}${fresh ? "&fresh=1" : ""}`, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)]),
          });
          if (controller.signal.aborted) return false;
          if (!response.ok) {
            responses.delete(key);
            publish();
            return legacy && response.status === 404;
          }
          const data = await response.json() as IndexerResponse;
          if (controller.signal.aborted) return false;
          responses.set(key, {
            ...data,
            listings: (data.listings ?? []).map(listing => ({ ...listing, legacy })),
            activity: data.activity ?? [],
          });
          publish();
          return data.configured === false || (!data.stale && !data.syncError && data.sync?.caughtUp === true);
        } catch {
          if (!controller.signal.aborted) { responses.delete(key); publish(); }
          return false;
        }
      }));
      pending.delete(chainId);
      if (controller.signal.aborted) return;
      setListingFeeds(previous => ({ ...previous, [chainId]: complete.every(Boolean) ? "ready" : "partial" }));
      if (refreshAgain.delete(chainId)) void refreshNetwork(chainId, true);
    }

    refreshPrices.current = () => refresh(undefined, true);

    function refresh(onlyChainId?: number, fresh = false) {
      for (const id of liveIds) if (onlyChainId === undefined || id === onlyChainId) void refreshNetwork(id, fresh);
    }

    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setSavedAsks([]); setListings([]);
      setActivity([]);
      setListingFeeds(Object.fromEntries(liveIds.map(id => [id, "loading"])));
      refresh();
    });
    const refreshVisible = () => { if (!document.hidden) refresh(); };
    const timer = window.setInterval(refreshVisible, MARKETPLACE_REFRESH_INTERVAL);
    window.addEventListener("focus", refreshVisible);
    const unsubscribe = onMarketplaceUpdate(chainId => refresh(chainId, true));
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", refreshVisible); unsubscribe(); };
  }, [address, selectedChain, walletChainId, networkSelectionReady]);

  const collectionsByContract = new Map<string, { key: string; name: string; contract: string }>();
  const heldByKey = new Map<string, WalletNft>();
  for (const nft of walletNfts) {
    const contract = nft.contractAddress;
    const chainId = nft.chainId ?? 109;
    heldByKey.set(profileListingKey(chainId, contract, nft.tokenId), nft);
    const key = `${chainId}:${contract.toLowerCase()}`;
    const name = nft.collection?.trim();
    const previous = collectionsByContract.get(key);
    if (!previous || (name && previous.name === "Unknown collection")) {
      collectionsByContract.set(key, { key, contract, name: name || "Unknown collection" });
    }
  }
  const profileCollections = [...collectionsByContract.values()];
  function clearCollectionFilters() {
    setNftQuery("");
    setStatusFilter("all");
    setCollectionFilter("all");
  }
  const cardScope = JSON.stringify([address, activeTab, selectedChain, walletChainId, collectionView, collectionFilter, statusFilter, nftQuery]);
  const cardLimit = visibleCards.scope === cardScope ? visibleCards.count : PROFILE_PAGE_SIZE;
  const priceRequest = JSON.stringify(walletNfts.filter(nft => {
    const chain = nft.chainId ?? 109;
    return isMarketplaceChainId(chain) && isMarketplaceLive(chain)
      && (collectionFilter === "all" || collectionFilter === `${chain}:${nft.contractAddress.toLowerCase()}`)
      && matchesNftQuery(nftQuery, [nft.name, nft.collection, nft.contractAddress, nft.tokenId, getMarketplaceChain(chain).name]);
  }).slice(0, Math.min(cardLimit, 96)).map(nft => ({
    chainId: nft.chainId ?? 109,
    id: profileListingKey(nft.chainId ?? 109, nft.contractAddress, nft.tokenId),
    edition: isEditionNft(nft),
  })));

  useEffect(() => {
    if (!address || (activeTab !== "portfolio" && activeTab !== "listings")) return;
    const items = JSON.parse(priceRequest) as Array<{ chainId: MarketplaceChainId; id: string; edition: boolean }>;
    if (!items.length) return;
    const controller = new AbortController();
    let pending = false;

    async function checkPrices(onlyChain?: number) {
      if (pending) return;
      pending = true;
      const groups = new Map<number, typeof items>();
      for (const item of items) {
        if (onlyChain !== undefined && item.chainId !== onlyChain) continue;
        const group = groups.get(item.chainId) ?? [];
        group.push(item);
        groups.set(item.chainId, group);
      }
      try {
        await Promise.all([...groups].map(async ([chainId, group]) => {
          for (let offset = 0; offset < group.length; offset += PROFILE_PAGE_SIZE) {
            if (controller.signal.aborted) return;
            try {
              const response = await fetch("/api/profile-prices", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ chainId, wallet: address, items: group.slice(offset, offset + PROFILE_PAGE_SIZE) }),
                signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
              });
              if (!response.ok) continue;
              const { quotes } = await response.json() as { quotes: Omit<ListingQuote, "checkedAt">[] };
              const checkedAt = Date.now();
              if (!controller.signal.aborted) setPriceQuotes(current => ({
                ...current,
                ...Object.fromEntries(quotes.map(quote => [`${quote.id}:${quote.legacy}`, { ...quote, checkedAt }])),
              }));
            } catch { /* Keep the indexer prices when direct reads are unavailable. */ }
          }
        }));
      } finally {
        pending = false;
      }
    }

    void checkPrices();
    const refresh = () => { if (!document.hidden) void checkPrices(); };
    const timer = window.setInterval(refresh, MARKETPLACE_REFRESH_INTERVAL);
    const unsubscribe = onMarketplaceUpdate(chain => { void checkPrices(chain); });
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", refresh); unsubscribe(); };
  }, [address, activeTab, priceRequest]);

  const quoteCutoff = Date.now() - 2 * MARKETPLACE_REFRESH_INTERVAL;
  const liveQuotes = Object.fromEntries(Object.entries(priceQuotes).filter(([, quote]) => quote.checkedAt >= quoteCutoff));
  const listings = [
    ...indexedListings.filter(item => !liveQuotes[`${profileListingKey(item.chainId, item.nftAddress, item.tokenId)}:${item.legacy}`]),
    ...Object.values(liveQuotes).flatMap(quote => quote.listings).filter(item =>
      heldByKey.has(profileListingKey(item.chainId, item.nftAddress, item.tokenId))),
  ];
  function listingStatus(chainId: number, key: string) {
    if (!isMarketplaceChainId(chainId) || !isMarketplaceLive(chainId)) return "Trading unavailable";
    if (listingFeeds[chainId] === "ready" || (liveQuotes[`${key}:false`] && liveQuotes[`${key}:true`])) return "Not listed";
    return listingFeeds[chainId] === "partial" ? "Price unavailable" : "Checking listing price…";
  }
  const pricesByNft = new Map<string, IndexedListing[]>();
  for (const listing of listings) {
    const key = profileListingKey(listing.chainId, listing.nftAddress, listing.tokenId);
    if(listing.legacy)continue;
    const previous = pricesByNft.get(key) ?? [];
    previous.push(listing);
    pricesByNft.set(key, previous);
  }
  const partialListingNetworks = Object.entries(listingFeeds).filter(([, status]) => status === "partial")
    .map(([id]) => getMarketplaceChain(Number(id)).name);
  const listingsLoading = Object.values(listingFeeds).some(status => status === "loading");
  const filteredNfts = walletNfts.filter(nft => {
    const chainId = nft.chainId ?? 109;
    const key = profileListingKey(chainId, nft.contractAddress, nft.tokenId);
    if (collectionFilter !== "all" && `${chainId}:${nft.contractAddress.toLowerCase()}` !== collectionFilter) return false;
    if (!matchesNftQuery(nftQuery, [nft.name, nft.collection, nft.contractAddress, nft.tokenId, getMarketplaceChain(chainId).name])) return false;
    const isListed = pricesByNft.has(key);
    if (statusFilter === "listed") return isListed;
    if (statusFilter === "not-listed") return !isListed && listingStatus(chainId, key) === "Not listed";
    return true;
  });

  const magazineCount = walletNfts.filter(nft => isShibMagazine(nft.chainId ?? 109, nft.contractAddress)).length;
  const magazineFilter = `${shibMagazine.chainId}:${shibMagazine.contract}`;
  const holdingsNetwork = selectedChain === "wallet" ? walletChainId : selectedChain;
  const manualChain = holdingsNetwork === 25 || holdingsNetwork === 109 || holdingsNetwork === 5042 ? holdingsNetwork : missingNetwork;
  const activeListingChain = selectedChain === "wallet" && walletChainId in marketplaceChains ? walletChainId as MarketplaceChainId : selectedChain;
  const filteredListings = activeListingChain === "all" 
    ? listings 
    : listings.filter(l => l.chainId === activeListingChain);
  const matchingListings=filteredListings.filter(listing=>{
    const held=heldByKey.get(profileListingKey(listing.chainId, listing.nftAddress, listing.tokenId));
    return matchesNftQuery(nftQuery,[held?.name,held?.collection,listing.nftAddress,listing.tokenId,getMarketplaceChain(listing.chainId).name]);
  });
  const matchingCollections = new Map<string, { nft: WalletNft; count: number }>();
  if (collectionView && activeTab === "portfolio") {
    for (const nft of filteredNfts) {
      const key = `${nft.chainId ?? 109}:${nft.contractAddress.toLowerCase()}`;
      const collection = matchingCollections.get(key);
      if (collection) collection.count++;
      else matchingCollections.set(key, { nft, count: 1 });
    }
  }
  const cardTotal = activeTab === "listings" ? matchingListings.length : collectionView ? matchingCollections.size : filteredNfts.length;
  const filteredActivity=activity.filter(item=>activityFilter==="all"||item.eventType===activityFilter);
  const visibleActivity=filteredActivity.slice(0,activityLimit);
  const selectedCount=bulkSelection?.tokenIds.length??0;
  const selectedItems=bulkSelection?.tokenIds.map(tokenId=>walletNfts.find(nft=>nft.chainId===bulkSelection.chainId&&nft.contractAddress.toLowerCase()===bulkSelection.collection.toLowerCase()&&nft.tokenId===tokenId)).filter((nft):nft is WalletNft=>!!nft)??[];
  const selectedEdition=selectedItems.length>0&&isEditionNft(selectedItems[0]);
  function toggleBulkNft(nft:WalletNft,chainId:MarketplaceChainId,checked:boolean){
    setBulkSelection(current=>{
      const sameCollection=current?.chainId===chainId&&current.collection.toLowerCase()===nft.contractAddress.toLowerCase();
      const tokenIds=sameCollection?current.tokenIds:[];
      const next=checked?[...tokenIds.filter(id=>id!==nft.tokenId),nft.tokenId]:tokenIds.filter(id=>id!==nft.tokenId);
      return next.length?{chainId,collection:nft.contractAddress,tokenIds:next}:null;
    });
  }

  if (!address) {
    return (
      <main className="royal-page aura-profile-page aura-profile-disconnected"><div className="aura-profile-cover" aria-hidden="true"/>
        <section className="royal-page-hero">
          <div className="royal-badge">
            <Wallet size={16} />
            <span>Profile</span>
          </div>
          <h1>Your collection starts here.</h1>
          <p>Connect your wallet to view your profile and manage your NFTs.</p>
        </section>

        <section className="royal-content">
          <div className="royal-empty-state">
            <Wallet size={48} />
            <h2>Connect Your Wallet</h2>
            <p>Connect your wallet to view your profile and manage your NFTs.</p>
            <ConnectButton.Custom>
              {({ openConnectModal }) => (
                <button onClick={openConnectModal} className="royal-primary-button royal-profile-connect-button">
                  Connect Wallet
                  <Wallet size={18} />
                </button>
              )}
            </ConnectButton.Custom>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className={`royal-page aura-profile-page profile-density-${density}`}>
      <ProfileImages key={address} address={address}>{avatar => (
          <section className="royal-profile-header">
            <div className="royal-profile-info">
              <ProfileWalletIdentity address={address} customAvatar={avatar}/>
              <Link href="/wallet" className="hoj-profile-withdraw-link">Wallet & proceeds <ArrowUpRight size={15}/></Link>
            </div>
            <div className="royal-profile-stats">
              <div>
                <strong>{walletNfts.length}</strong>
                <span>NFTs</span>
              </div>
              <div>
                <strong>{listings.length}</strong>
                <span>Listed</span>
              </div>
              <div>
                <strong>{activity.length}</strong>
                <span>Activity</span>
              </div>
            </div>
          </section>
      )}</ProfileImages>

      <details className="aura-feature-panel aura-profile-seller">
        <summary>Seller tools</summary>
        <div className="aura-exhibition-controls">
          <button onClick={() => setActiveTab("listings")}>{listings.length} listings</button>
          <button onClick={() => setActiveTab("offers")}>Review offers</button>
        </div>
        <h3>Recent sales</h3>
        {activity.some(item => item.eventType === "sold" && item.seller?.toLowerCase() === address.toLowerCase()) ? <ul>{activity.filter(item => item.eventType === "sold" && item.seller?.toLowerCase() === address.toLowerCase()).slice(0, 5).map(item =>
          <li key={item.id}><a href={transactionUrl(item.chainId, item.transactionHash)} target="_blank" rel="noreferrer">NFT #{item.tokenId} · {getMarketplaceChain(item.chainId).name} · {item.price ? formatEther(BigInt(item.price)) + " " + getMarketplaceChain(item.chainId).currency : "View sale"} ↗</a></li>
        )}</ul> : <p>No indexed sales for your selected networks.</p>}
        <details className="aura-profile-proceeds" onToggle={event => setProceedsOpen(event.currentTarget.open)}>
          <summary>Withdrawable balances</summary>
          <ul>{proceedsOpen && Object.values(marketplaceChains).filter(chain => chain.marketplaceStatus === "live").map(chain => <ProfileBalance key={chain.id} chainId={chain.id} owner={address}/>)}</ul>
          <Link href="/wallet">Open withdrawals <ArrowUpRight size={14}/></Link>
        </details>
      </details>
      <nav className="royal-profile-tabs" aria-label="Profile sections">
        <button 
          className={activeTab === "portfolio" ? "active" : ""} aria-current={activeTab === "portfolio" ? "true" : undefined}
          onClick={() => setActiveTab("portfolio")}
        >
          Collected ({walletNfts.length})
        </button>
        <button 
          className={activeTab === "listings" ? "active" : ""} aria-current={activeTab === "listings" ? "true" : undefined}
          onClick={() => setActiveTab("listings")}
        >
          Listings ({listings.length})
        </button>
        <button 
          className={activeTab === "offers" ? "active" : ""} aria-current={activeTab === "offers" ? "true" : undefined}
          onClick={() => setActiveTab("offers")}
        >
          Offers {offerAttention?.owner === address && offerAttention.count > 0 && <span className="aura-profile-badge" aria-label="Incoming offers">{offerAttention.count}</span>}
        </button>
        <button 
          className={activeTab === "created" ? "active" : ""} aria-current={activeTab === "created" ? "true" : undefined}
          onClick={() => setActiveTab("created")}
        >
          Created
        </button>
        <button 
          className={activeTab === "activity" ? "active" : ""} aria-current={activeTab === "activity" ? "true" : undefined}
          onClick={() => setActiveTab("activity")}
        >
          Activity
        </button>
        <button 
          className={activeTab === "notifications" ? "active" : ""} aria-current={activeTab === "notifications" ? "true" : undefined}
          onClick={() => setActiveTab("notifications")}
        >
          Notifications
        </button>
      </nav>

      <div className="aura-profile-search-row">
        <label className="aura-profile-network">
          <span>Network</span>
          <select value={selectedChain} onChange={event => {setCollectionFilter("all");chooseNetwork(event.target.value);}}>
            <option value="pick">Choose a network</option>
            <option value="wallet">Wallet network</option>
            <option value="all">All networks</option>
            {Object.values(marketplaceChains).map(chain => <option key={chain.id} value={chain.id}>{chain.name}</option>)}
          </select>
        </label>
        {(activeTab==="portfolio"||activeTab==="listings")&&<label className="nft-inline-search profile-nft-search aura-profile-primary-search">
          <Search size={17} aria-hidden="true"/>
          <input type="search" value={nftQuery} onChange={event=>setNftQuery(event.target.value)} aria-label="Search your NFTs" placeholder="Search your NFTs"/>
        </label>}
      </div>
      {activeTab === "portfolio" && <div className="aura-profile-toolbar"><button type="button" onClick={()=>setProfileFilters(open=>!open)} aria-expanded={profileFilters} aria-controls="aura-profile-filters"><SlidersHorizontal size={16}/> Filters</button>
        {magazineCount > 0 && <button type="button" aria-pressed={collectionFilter === magazineFilter} onClick={() => {
          clearCollectionFilters();
          setCollectionFilter(collectionFilter === magazineFilter ? "all" : magazineFilter);
          setCollectionView(false);
        }}>{shibMagazine.name} ({magazineCount})</button>}
        <div role="group" aria-label="Collection view">
          <button type="button" aria-pressed={!collectionView} onClick={() => setCollectionView(false)}>Items</button>
          <button type="button" aria-pressed={collectionView} onClick={() => setCollectionView(true)}>Collections</button>
        </div>
        <span>{filteredNfts.length} items loaded</span>
        <div className="aura-density-control" role="group" aria-label="Artwork size"><button aria-pressed={density==="comfortable"} aria-label="Larger cards" onClick={()=>setDensity("comfortable")}><Grid2X2 size={17}/></button><button aria-pressed={density==="compact"} aria-label="Compact cards" onClick={()=>setDensity("compact")}><LayoutGrid size={17}/></button></div>
      </div>}
      {activeTab === "portfolio" && <div className="aura-profile-chips">
        {nftQuery && <button onClick={() => setNftQuery("")}>Search: {nftQuery} ×</button>}
        {statusFilter !== "all" && <button onClick={() => setStatusFilter("all")}>{statusFilter === "listed" ? "Listed" : "Not listed"} ×</button>}
        {collectionFilter !== "all" && <button onClick={() => setCollectionFilter("all")}>{profileCollections.find(collection => collection.key === collectionFilter)?.name ?? "Collection"} ×</button>}
      </div>}
      <div className={`aura-profile-browser ${activeTab === "portfolio" && profileFilters?"filters-open":""}`}>
      <section id="aura-profile-filters" className="royal-profile-filters" aria-label="Filter your collection">
        <div className="aura-profile-filter-heading"><h2>Filters</h2><button onClick={()=>{setNftQuery("");setStatusFilter("all");setCollectionFilter("all");}}>Clear</button></div>
        {activeTab==="portfolio"&&<label className="royal-filter-group">
          <span>Status</span>
          <select 
            value={statusFilter} 
            onChange={(e) => setStatusFilter(e.target.value as "all" | "listed" | "not-listed")}
          >
            <option value="all">All</option>
            <option value="listed">Listed</option>
            <option value="not-listed">Not Listed</option>
          </select>
        </label>}
        {activeTab==="portfolio"&&<label className="royal-filter-group"><span>Collection</span><select value={collectionFilter} onChange={event=>setCollectionFilter(event.target.value)}><option value="all">All collections</option>{profileCollections.map(collection=><option key={collection.key} value={collection.key}>{collection.name} · {shortContract(collection.contract)}</option>)}</select></label>}
      </section>

      <section className="royal-profile-content">
        {(activeTab === "portfolio" || activeTab === "listings") && partialListingNetworks.length > 0 &&
          <p role="status">Full listing history is unavailable on {partialListingNetworks.join(", ")}. <button type="button" onClick={() => refreshPrices.current()}>Refresh prices</button></p>}

        {activeTab==="portfolio"&&address&&(holdingsNetwork===25||holdingsNetwork===109||holdingsNetwork===5042||holdingsNetwork==="all")&&<details className="aura-profile-missing"><summary>Add a missing NFT</summary><form className="nft-inline-search profile-nft-search" onSubmit={async event=>{
          event.preventDefault();
          setMissingNftError("");
          setVerifyingMissingNft(true);
          try {
            const params=new URLSearchParams({owner:address,chainId:String(manualChain),contract:missingContract.trim(),tokenId:missingTokenId.trim()});
            const response=await fetch(`/api/wallet-nfts/verify?${params}`);
            const data=await response.json() as {nft?:WalletNft;error?:string};
            if(!response.ok||!data.nft)throw new Error(data.error??"Could not verify this NFT.");
            const nft=data.nft;
            setWalletNfts(previous=>previous.some(item=>item.chainId===manualChain&&item.contractAddress.toLowerCase()===nft.contractAddress.toLowerCase()&&item.tokenId===nft.tokenId)
              ?previous.map(item=>item.chainId===manualChain&&item.contractAddress.toLowerCase()===nft.contractAddress.toLowerCase()&&item.tokenId===nft.tokenId?nft:item)
              :[...previous,nft]);
            const storageKey=`hoj:${getMarketplaceChain(manualChain).slug}-nfts:${address.toLowerCase()}`;
            const saved=JSON.parse(localStorage.getItem(storageKey)??"[]") as Array<{contract:string;tokenId:string}>;
            const entries=Array.isArray(saved)?saved:[];
            if(!entries.some(item=>item.contract.toLowerCase()===nft.contractAddress.toLowerCase()&&item.tokenId===nft.tokenId))
              localStorage.setItem(storageKey,JSON.stringify([...entries,{contract:nft.contractAddress,tokenId:nft.tokenId}]));
            setMissingContract("");setMissingTokenId("");
          } catch(error) {setMissingNftError(error instanceof Error?error.message:"Could not verify this NFT.");}
          finally {setVerifyingMissingNft(false);}
        }}>
          {holdingsNetwork === "all" && <select aria-label="NFT network" value={manualChain} onChange={event => setMissingNetwork(event.target.value === "25" ? 25 : event.target.value === "109" ? 109 : 5042)}>
            <option value={25}>Cronos</option><option value={109}>Shibarium</option><option value={5042}>Arc</option>
          </select>}
          <input aria-label="NFT contract address" placeholder="Contract address" value={missingContract} onChange={event=>setMissingContract(event.target.value)} required/>
          <input aria-label="NFT token ID" placeholder="Token ID" value={missingTokenId} onChange={event=>setMissingTokenId(event.target.value)} required/>
          <button type="submit" disabled={verifyingMissingNft}>{verifyingMissingNft?"Verifying…":"Add NFT"}</button>
          {missingNftError&&<span role="alert">{missingNftError}</span>}
        </form></details>}
        {activeTab==="portfolio"&&indexedCoverage.length>0&&<p className="royal-holdings-coverage-note">{indexedCoverage.join(", ")} automatic discovery may miss some NFTs. Use Add a missing NFT to verify one directly.</p>}
        {activeTab==="portfolio"&&explorerFallbacks.length > 0 && (
          <div className="royal-explorer-fallbacks" role="status">
            <div>
              <strong>Holdings could not be fully verified on {explorerFallbacks.map(item=>item.chainName).join(", ")}</strong>
              <button type="button" disabled={loading} onClick={() => setRetry(value => value + 1)}>{loading ? "Retrying…" : "Retry missing networks"}</button>
              <p>NFTs we found are shown below. Missing items may appear after the provider recovers; this warning does not mean your wallet is empty.</p>
            </div>
            <div className="royal-explorer-links">
              {explorerFallbacks.map((fallback) => (
                <a key={fallback.chainId} href={fallback.url} target="_blank" rel="noreferrer">
                  {fallback.chainName} · View on explorer
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              ))}
            </div>
            <ul>{explorerFallbacks.map(fallback=><li key={fallback.chainId}><strong>{fallback.chainName}:</strong> {fallback.reason}</li>)}</ul>
          </div>
        )}
        {activeTab === "portfolio" && loading && walletNfts.length > 0 && <p role="status">Checking remaining wallet holdings…</p>}
        {activeTab === "portfolio" && loading && walletNfts.length === 0 ? (
          <div className="royal-loading-grid">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="royal-skeleton-card" />
            ))}
          </div>
        ) : (
          <>
            {activeTab === "portfolio" && (
              <><div className="royal-portfolio-grid">
                {filteredNfts.length > 0 ? (
                  collectionView ? [...matchingCollections].slice(0, cardLimit).map(([key, { nft, count }]) => {
                    const name = collectionsByContract.get(key)?.name ?? "Unknown collection";
                    return <button className="aura-profile-collection" key={key} onClick={() => {setCollectionFilter(key);setCollectionView(false);}}>
                      <NftArtwork imageUrl={nft.imageUrl} name={name}/>
                      <strong>{name}</strong><span title={nft.contractAddress}>{shortContract(nft.contractAddress)} · {count} items</span>
                    </button>;
                  }) : filteredNfts.slice(0, cardLimit).map((nft) => {
                    const nftChainId = nft.chainId || 109; // Default to Shibarium if not set
                    const isEdition=isEditionNft(nft);
                    const nftListings = pricesByNft.get(profileListingKey(nftChainId, nft.contractAddress, nft.tokenId)) ?? [];
                    const activeListing = nftListings[0];
                    const saved=savedAsks.filter(item=>item.chainId===nftChainId && item.nftAddress.toLowerCase()===nft.contractAddress.toLowerCase() && item.tokenId===nft.tokenId);
                    const nftHref = profileListingHref(nftChainId, nft.contractAddress, nft.tokenId, activeListing?.legacy);
                    const sameSelection=bulkSelection?.chainId===nftChainId&&bulkSelection.collection.toLowerCase()===nft.contractAddress.toLowerCase();
                    const selectionReason=!isMarketplaceChainId(nftChainId)||!isMarketplaceLive(nftChainId)?`Bulk listing is not live on ${getMarketplaceChain(nftChainId).name}.`:isEdition&&(!nft.quantity||!/^\d+$/.test(nft.quantity)||BigInt(nft.quantity)===0n)?"No editions from this wallet are available to list.":sameSelection&&selectedCount>0&&selectedEdition!==isEdition?"Select ERC-721 NFTs and editions separately.":!isEdition&&activeListing?"This NFT is already listed.":null;
                    const selected=bulkSelection?.chainId===nftChainId&&bulkSelection.collection.toLowerCase()===nft.contractAddress.toLowerCase()&&bulkSelection.tokenIds.includes(nft.tokenId);
                    
                    return (
                      <div key={`${nftChainId}-${nft.contractAddress}-${nft.tokenId}`} className="royal-profile-nft-choice"><Link href={nftHref} className="royal-profile-nft" prefetch={false}>
                        <NftArtwork key={nft.videoUrl ?? nft.imageUrl ?? "no-media"} imageUrl={nft.imageUrl} videoUrl={nft.videoUrl} name={nftDisplayName(nft.name, nft.collection, nft.tokenId)} />
                        <div className="royal-nft-details">
                          <small>{nft.collection?.trim() || collectionsByContract.get(`${nft.chainId}:${nft.contractAddress.toLowerCase()}`)?.name || "Unknown collection"}</small>
                          <small title={nft.contractAddress}>{getMarketplaceChain(nftChainId).name} · {shortContract(nft.contractAddress)}</small>
                          <ProfileNftTitle chainId={nftChainId} contract={nft.contractAddress} tokenId={nft.tokenId} name={nft.name} collection={nft.collection} />
                          <div className="royal-nft-status">
                            {nftListings.length ? nftListings.map(listing => (
                              <span key={`${listing.id}:${listing.legacy}`} className="listed">
                                {"Listed · "}
                                {formatEther(BigInt(listing.price))} {listing.currency ?? getMarketplaceChain(nftChainId).currency}
                                {listing.tokenType === "ERC-1155" && " per edition"}
                                <UsdEstimate wei={listing.price} currency={listing.currency ?? getMarketplaceChain(nftChainId).currency}/>
                              </span>
                            )) : saved.length ? saved.map(item=><span className="not-listed" key={item.currency??"native"}>Last listed · {formatEther(BigInt(item.price))} {item.currency??getMarketplaceChain(nftChainId).currency}{item.tokenType==="ERC-1155"?" per edition":""}</span>) : (
                              <span className="not-listed">{listingStatus(nftChainId, profileListingKey(nftChainId, nft.contractAddress, nft.tokenId))}</span>
                            )}
                          </div>
                        </div>
                      </Link><div className="aura-profile-card-actions">
                        <button type="button" onClick={() => setPreview(nft)}>Quick view</button>
                        {activeListing || (isMarketplaceChainId(nftChainId) && isMarketplaceLive(nftChainId)) ? <Link href={nftHref} prefetch={false}>{activeListing ? "Manage listing" : "List"}</Link> : null}
                      </div><label className="royal-profile-select" title={selectionReason??"Select for listing"}><input type="checkbox" aria-label={selectionReason??`Select ${nftDisplayName(nft.name, nft.collection, nft.tokenId)} for listing`} checked={!!selected} disabled={!!selectionReason||(selectedCount>=20&&!selected)} onChange={event=>{if(isMarketplaceChainId(nftChainId))toggleBulkNft(nft,nftChainId,event.target.checked);}}/></label></div>
                    );
                  })
                ) : (
                  <div className="royal-empty-state">
                    <ImageIcon size={48} />
                    <h2>{walletNfts.length ? "No NFTs match your filters" : (holdingsError || explorerFallbacks.length > 0) ? "Couldn’t load all holdings" : "No NFTs found on this network"}</h2>
                    {walletNfts.length ? <button onClick={clearCollectionFilters}>Clear filters</button> : (holdingsError || explorerFallbacks.length > 0) ? <button onClick={() => setRetry(value => value + 1)}>Retry loading</button> : <Link href="/market">Explore Market</Link>}
                  </div>
                )}
              </div></>
            )}

            {activeTab === "listings" && (
              <div className="royal-listings-grid">
                {matchingListings.length > 0 ? (
                  matchingListings.slice(0, cardLimit).map((listing) => {
                    const chain = getMarketplaceChain(listing.chainId);
                    const held = heldByKey.get(profileListingKey(listing.chainId, listing.nftAddress, listing.tokenId));
                    return (
                      <div key={`${listing.id}:${listing.legacy}`} className="royal-listing-card">
                        <div className="royal-listing-price">
                          <span>{listing.tokenType === "ERC-1155" ? "Price per edition" : "Price"}</span>
                          <strong>{formatEther(BigInt(listing.price))} {listing.currency ?? chain.currency}<UsdEstimate wei={listing.price} currency={listing.currency ?? chain.currency}/></strong>
                        </div>
                        <div className="royal-listing-details">
                          <small>{chain.name}{listing.legacy ? " · Outstanding order" : ""}</small>
                          <ProfileNftTitle chainId={listing.chainId} contract={listing.nftAddress} tokenId={listing.tokenId} name={held?.name} collection={held?.collection} /><Link href={profileListingHref(listing.chainId, listing.nftAddress, listing.tokenId, listing.legacy)} prefetch={false}>{listing.legacy?"Review outstanding order":"Manage listing"}</Link>
                          <p>{listing.nftAddress.slice(0, 8)}…</p>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="royal-empty-state">
                    <ImageIcon size={48} />
                    <h2>{listingsLoading ? "Checking listing prices…" : partialListingNetworks.length ? "Couldn’t verify all listings" : "No active listings"}</h2>
                  </div>
                )}
              </div>
            )}

            {(activeTab === "portfolio" || activeTab === "listings") && cardTotal > cardLimit &&
              <button type="button" className="royal-secondary-button" onClick={() => setVisibleCards({ scope: cardScope, count: cardLimit + PROFILE_PAGE_SIZE })}>
                {activeTab === "listings" ? "Show more listings" : collectionView ? "Show more collections" : "Show more NFTs"} ({cardLimit} of {cardTotal})
              </button>}
            {activeTab === "activity" && (
              <div className="profile-activity-layout">
                <aside className="profile-activity-sidebar"><h2>Status</h2><div className="profile-activity-chips">{([ ["all","All"],["sold","Sale"],["listed","Listing"],["canceled","Cancellation"],["withdrawn","Withdrawal"] ] as const).map(([value,label])=><button key={value} type="button" className={activityFilter===value?"active":""} aria-pressed={activityFilter===value} onClick={()=>{setActivityFilter(value);setActivityLimit(30);}}>{label}</button>)}</div><p>Confirmed activity on House of Joshi marketplace contracts.</p></aside>
                <div className="profile-activity-main">
                  <div className="profile-activity-table" role="table" aria-label="Marketplace activity">
                    <div className="profile-activity-table-head" role="row"><span>Event</span><span>Item</span><span>Price</span><span>From</span><span>To</span><span>Network / Block</span></div>
                    {visibleActivity.map(item=>{
                      const chain=getMarketplaceChain(item.chainId);
                      const nft=item.nftAddress&&item.tokenId?walletNfts.find(held=>held.chainId===item.chainId&&held.contractAddress.toLowerCase()===item.nftAddress?.toLowerCase()&&held.tokenId===item.tokenId):null;
                      const imageUrl=item.nftAddress&&item.tokenId?nft?.imageUrl??`/api/nft-image?${new URLSearchParams({chainId:String(item.chainId),contract:item.nftAddress,tokenId:item.tokenId})}`:null;
                      const label={listed:"Listing",sold:"Sale",canceled:"Cancellation",withdrawn:"Withdrawal"}[item.eventType];
                      return <div key={item.id} className="profile-activity-table-row" role="row">
                        <div className="profile-activity-event"><span className={`profile-activity-event-icon ${item.eventType}`}>{item.eventType==="sold"?<TrendingUp size={17}/>:item.eventType==="listed"?<Gift size={17}/>:<Activity size={17}/>}</span><strong>{label}</strong></div>
                        <div className="profile-activity-item">{item.nftAddress&&item.tokenId?<><NftArtwork imageUrl={imageUrl} name={nftDisplayName(nft?.name, nft?.collection, item.tokenId)}/><Link href={`/nft/${item.chainId}/${item.nftAddress}/${item.tokenId}?from=profile`}>{nftDisplayName(nft?.name, nft?.collection, item.tokenId)}<small>{nft?.collection??`${item.nftAddress.slice(0,6)}…${item.nftAddress.slice(-4)}`}</small></Link></>:<span>Marketplace proceeds</span>}</div>
                        <span className="profile-activity-price">{item.price?`${formatEther(BigInt(item.price))} ${chain.currency}`:"—"}</span>
                        <span className="profile-activity-address">{item.seller?item.seller.toLowerCase()===address.toLowerCase()?"You":`${item.seller.slice(0,6)}…${item.seller.slice(-4)}`:"—"}</span>
                        <span className="profile-activity-address">{item.buyer?item.buyer.toLowerCase()===address.toLowerCase()?"You":`${item.buyer.slice(0,6)}…${item.buyer.slice(-4)}`:"—"}</span>
                        <a className="profile-activity-block" href={transactionUrl(item.chainId,item.transactionHash)} target="_blank" rel="noreferrer" aria-label={`View ${label.toLowerCase()} transaction on ${chain.name} explorer`}>{chain.name}<small>Block {item.blockNumber} ↗</small></a>
                      </div>;
                    })}
                  </div>
                  {filteredActivity.length===0&&<div className="royal-empty-state"><Activity size={48}/><h2>No {activityFilter==="all"?"Activity":`${activityFilter} Activity`} Yet</h2><p>Confirmed marketplace events will appear here.</p></div>}
                  {filteredActivity.length>activityLimit&&<button type="button" className="profile-activity-more" onClick={()=>setActivityLimit(limit=>limit+30)}>Show more activity</button>}
                </div>
              </div>
            )}

            {activeTab === "offers" && <WalletOffers initialChainId={isMarketplaceChainId(walletChainId) ? walletChainId : 109}/>}

            {activeTab === "created" && (
              <div className="royal-empty-state">
                <Sparkles size={64} />
                <h2>No Created NFTs</h2>
                <p>NFTs you create will appear here.</p>
              </div>
            )}

            {activeTab === "notifications" && (
              <div className="royal-notifications-section">
                <div className="royal-email-settings">
                  <h3><Mail size={20} /> Email Notifications</h3>
                  <p>Receive email notifications when your NFTs are sold or when you receive offers.</p>
                  
                  <div className="royal-notification-inputs">
                    <label>
                      <span>Email Address</span>
                      <input
                        type="email"
                        placeholder="your@email.com"
                        value={notificationSettings.email}
                        onChange={(e) => setNotificationSettings(prev => ({ ...prev, email: e.target.value }))}
                      />
                    </label>
                    
                    <label className="royal-notification-toggle">
                      <input
                        type="checkbox"
                        checked={notificationSettings.emailEnabled}
                        onChange={(e) => setNotificationSettings(prev => ({ ...prev, emailEnabled: e.target.checked }))}
                      />
                      <span>Enable email notifications</span>
                    </label>
                    
                    <label className="royal-notification-toggle">
                      <input
                        type="checkbox"
                        checked={notificationSettings.salesEnabled}
                        onChange={(e) => setNotificationSettings(prev => ({ ...prev, salesEnabled: e.target.checked }))}
                      />
                      <span>Notify me when my NFTs sell</span>
                    </label>
                    
                    <label className="royal-notification-toggle">
                      <input
                        type="checkbox"
                        checked={notificationSettings.offersEnabled}
                        onChange={(e) => setNotificationSettings(prev => ({ ...prev, offersEnabled: e.target.checked }))}
                      />
                      <span>Notify me about new offers</span>
                    </label>
                  </div>
                  
                  <button 
                    className="royal-primary-button"
                    onClick={async () => {
                      try {
                        // Save to localStorage
                        const settingsKey = `hoj:notification-settings:${address.toLowerCase()}`;
                        const settingsToSave = {
                          ...notificationSettings,
                          updatedAt: new Date().toISOString()
                        };
                        localStorage.setItem(settingsKey, JSON.stringify(settingsToSave));
                        
                        // Also save to API for future database integration
                        const response = await fetch('/api/notifications/settings', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            walletAddress: address,
                            ...notificationSettings
                          })
                        });
                        
                        if (response.ok) {
                          alert('Notification settings saved successfully!');
                        } else {
                          alert('Notification settings saved locally (API failed).');
                        }
                      } catch (error) {
                        console.error('Failed to save notification settings:', error);
                        alert('Failed to save notification settings.');
                      }
                    }}
                  >
                    Save Notification Settings
                  </button>
                </div>
                
                <div className="royal-notification-info">
                  <h3><Bell size={20} /> Notification Information</h3>
                  <ul>
                    <li><strong>Purchase Notifications:</strong> Confirmed purchases made through this site appear in the notification bell on this device.</li>
                    <li><strong>Sale Notifications:</strong> You&apos;ll receive an email when your listed NFT is sold</li>
                    <li><strong>Offer Notifications:</strong> Get notified when someone makes an offer on your NFT</li>
                    <li><strong>Transaction Details:</strong> Each email includes price, buyer, and transaction links</li>
                    <li><strong>Privacy:</strong> Your email is only used for marketplace notifications</li>
                  </ul>
                </div>
              </div>
            )}
          </>
        )}
      </section>
      </div>
      {preview && <dialog aria-labelledby="aura-profile-preview-title" className="market-art-preview aura-profile-preview" ref={node => {if (node && !node.open) node.showModal();}} onClose={() => setPreview(null)}>
        <form method="dialog"><button className="market-preview-close" aria-label="Close preview">×</button></form>
        <NftArtwork imageUrl={preview.imageUrl} videoUrl={preview.videoUrl} name={preview.name ?? "NFT artwork"}/>
        <ProfileNftTitle chainId={preview.chainId ?? 109} contract={preview.contractAddress} tokenId={preview.tokenId} name={preview.name} collection={preview.collection} preview />
        <p>{preview.collection?.trim() || collectionsByContract.get(`${preview.chainId}:${preview.contractAddress.toLowerCase()}`)?.name || "Unknown collection"} · {getMarketplaceChain(preview.chainId ?? 109).name}</p>
        <p>Contract <code className="aura-profile-contract">{preview.contractAddress}</code></p>
        <p>Token #{preview.tokenId}{preview.quantity && ` · ${preview.quantity} editions owned`}</p>
        {pricesByNft.get(profileListingKey(preview.chainId ?? 109, preview.contractAddress, preview.tokenId))?.map(listing =>
          <p key={`${listing.id}:${listing.legacy}`}>Listed · {formatEther(BigInt(listing.price))} {listing.currency ?? getMarketplaceChain(listing.chainId).currency}{listing.tokenType === "ERC-1155" && " per edition"}</p>
        )}
        {preview.traits?.length > 0 && <dl>{preview.traits.map((trait, index) => <div key={index}><dt>{trait.type}</dt><dd>{trait.value}</dd></div>)}</dl>}
        <Link href={`/nft/${preview.chainId ?? 109}/${preview.contractAddress}/${preview.tokenId}?from=profile`}>View NFT</Link>
        <a href={preview.explorerUrl?.startsWith("https://") ? preview.explorerUrl : getMarketplaceChain(preview.chainId ?? 109).explorerUrl + "/token/" + preview.contractAddress} target="_blank" rel="noreferrer">Explorer ↗</a>
      </dialog>}
      {bulkSelection&&selectedItems.length>0&&(selectedEdition?<ProfileEditionListingFlow key={`${bulkSelection.chainId}:${bulkSelection.collection.toLowerCase()}:edition`} chainId={bulkSelection.chainId} collection={bulkSelection.collection} items={selectedItems} onRemove={tokenId=>setBulkSelection(current=>{const remaining=current?.tokenIds.filter(id=>id!==tokenId)??[];return current&&remaining.length?{...current,tokenIds:remaining}:null;})} onClear={()=>setBulkSelection(null)}/>:<ProfileListingFlow key={`${bulkSelection.chainId}:${bulkSelection.collection.toLowerCase()}`} chainId={bulkSelection.chainId} collection={bulkSelection.collection} items={selectedItems} onRemove={tokenId=>setBulkSelection(current=>{const remaining=current?.tokenIds.filter(id=>id!==tokenId)??[];return current&&remaining.length?{...current,tokenIds:remaining}:null;})} onClear={()=>setBulkSelection(null)}/>)}
    </main>
  );
}
