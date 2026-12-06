"use client";

import { TrendingUp } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatEther } from "viem";
import { getMarketplaceChain, marketplaceChains, type MarketplaceChainId } from "@/lib/marketplace-chains";
import { UsdEstimate } from "../components/usd-estimate";

type Collection={nftAddress:string;floorPrice:string;listingCount:number;latestBlock:number};
type Indexer = { collections?: Collection[]; salesByAddress?: Record<string, number>; incomplete?: boolean };
type RankedCollection = { chainId: MarketplaceChainId; address: string; floorPrice: string | null; listingCount: number; sales: number; latestBlock: number };
const liveChains = Object.values(marketplaceChains).filter(chain => chain.marketplaceStatus === "live");
type ChainResult = { rows: RankedCollection[]; status: "ready" | "syncing" | "failed" | "loading" };

export default function RankingsPage() {
  const [results, setResults] = useState<Partial<Record<MarketplaceChainId, ChainResult>>>({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    for (const chain of liveChains) {
      const chainId = chain.id;
      const load = async () => {
        try {
          const response = await fetch(`/api/indexer?view=rankings&chainId=${chainId}`, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)]),
          });
          if (!response.ok) throw new Error("Rankings request failed");
          const data: Indexer = await response.json();
          const rows = new Map<string, RankedCollection>();
          for (const collection of data.collections ?? []) {
            const key = collection.nftAddress.toLowerCase();
            rows.set(key, { chainId, address: collection.nftAddress, floorPrice: collection.floorPrice, listingCount: collection.listingCount, sales: 0, latestBlock: collection.latestBlock });
          }
          for (const [address, sales] of Object.entries(data.salesByAddress ?? {})) {
            const row = rows.get(address) ?? { chainId, address, floorPrice: null, listingCount: 0, sales: 0, latestBlock: 0 };
            rows.set(address, { ...row, sales });
          }
          if (!controller.signal.aborted) {
            setResults(previous => ({ ...previous, [chainId]: { rows: [...rows.values()], status: data.incomplete ? "syncing" : "ready" } }));
          }
        } catch {
          if (!controller.signal.aborted) {
            setResults(previous => ({ ...previous, [chainId]: { rows: previous[chainId]?.rows ?? [], status: "failed" } }));
          }
        }
      };
      void load();
    }
    return () => controller.abort();
  }, [retry]);

  const rankings = Object.values(results).flatMap(result => result.rows)
    .sort((a, b) => b.sales - a.sales || b.listingCount - a.listingCount || b.latestBlock - a.latestBlock);
  const loading = liveChains.some(chain => !results[chain.id] || results[chain.id]?.status === "loading");
  const failed = liveChains.filter(chain => results[chain.id]?.status === "failed");
  const syncing = liveChains.filter(chain => results[chain.id]?.status === "syncing");

  function refreshRankings() {
    setResults(previous => Object.fromEntries(
      Object.entries(previous).map(([chainId, result]) => [chainId, { ...result, status: "loading" }])
    ));
    setRetry(previous => previous + 1);
  }

  return <main className="royal-page">
    <section className="royal-page-hero"><div className="royal-badge"><TrendingUp size={16}/><span>Rankings</span></div><h1>Marketplace Rankings</h1><p>Collections ranked by confirmed marketplace sales, then active listings. Prices stay in each network’s own currency.</p></section>
    <section className="royal-content hoj-rankings-content">
      <div role="status">
        {loading && <p className="hoj-rankings-state">Loading marketplace activity…</p>}
        {failed.length > 0 && <p className="hoj-rankings-state">Couldn’t load rankings for {failed.map(chain => chain.name).join(", ")}.</p>}
        {syncing.length > 0 && <p className="hoj-rankings-state">Rankings are still syncing for {syncing.map(chain => chain.name).join(", ")}.</p>}
      </div>
      {!loading && (failed.length > 0 || syncing.length > 0) &&
        <button className="royal-secondary-button" type="button" onClick={refreshRankings}>Refresh rankings</button>}
      {rankings.length===0 ? (!loading && failed.length === 0 && syncing.length === 0 &&
        <p className="hoj-rankings-state">No ranked collections are available yet.</p>) :<div className="hoj-rankings-list">{rankings.slice(0,50).map((item,index)=>{
          const chain=getMarketplaceChain(item.chainId);
          return <Link key={`${item.chainId}:${item.address.toLowerCase()}`} href={`/collection/${item.chainId}/${item.address}`} className="hoj-ranking-row">
            <span className="hoj-ranking-number">{index+1}</span><div className="hoj-ranking-collection"><strong>{item.address.slice(0,8)}…{item.address.slice(-6)}</strong><small>{chain.name}</small></div>
            <div><small>Sales</small><strong>{item.sales}</strong></div><div><small>Listed</small><strong>{item.listingCount}</strong></div><div><small>Floor</small><strong>{item.floorPrice!==null?<>{formatEther(BigInt(item.floorPrice))} {chain.currency}<UsdEstimate wei={item.floorPrice} currency={chain.currency}/></>:"—"}</strong></div>
          </Link>;
        })}</div>}
    </section>
  </main>;
}
