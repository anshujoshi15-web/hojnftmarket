"use client";

import { useEffect, useState } from "react";
import { formatEther } from "viem";
import { getMarketplaceChain, type MarketplaceChainId } from "@/lib/marketplace-chains";

type Collection = { chainId: MarketplaceChainId; contract: string; name?: string };
type Entry = { nftAddress: string; price?: string | null };
type IndexerResponse = { stale?: boolean; syncError?: string | null; listings?: Entry[]; activity?: Entry[] };
type Feed = { listings: Entry[]; activity: Entry[]; checkedAt: number };

export function CollectionComparison({ collections }: { collections: Collection[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [feeds, setFeeds] = useState<Record<string, Feed | null>>({});
  const key = (collection: Collection) => `${collection.chainId}:${collection.contract}`;
  const active = collections.filter(collection => selected.includes(key(collection)));
  const chains = [...new Set(active.map(collection => collection.chainId))].sort().join(",");
  useEffect(() => {
    if (!chains) return;
    const controller = new AbortController();
    setFeeds({});
    for (const chain of chains.split(",")) {
      void (async () => {
        let result: Feed | null = null;
        try {
          const feeds = await Promise.all([false, true].map(async legacy => {
            const response = await fetch(`/api/indexer?chainId=${chain}&view=discover${legacy ? "&legacy=1" : ""}`, { signal: controller.signal });
            if (legacy && response.status === 404) return { listings: [], activity: [] };
            const data = await response.json() as IndexerResponse | null;
            if (!response.ok || !data || data.stale || data.syncError || !Array.isArray(data.listings) || !Array.isArray(data.activity)) throw Error("Feed unavailable");
            return { listings: data.listings, activity: data.activity };
          }));
          result = { listings: feeds.flatMap(feed => feed.listings), activity: feeds.flatMap(feed => feed.activity), checkedAt: Date.now() };
        } catch {}
        if (!controller.signal.aborted) setFeeds(current => ({ ...current, [chain]: result }));
      })();
    }
    return () => controller.abort();
  }, [chains]);

  if (!collections.length) return null;
  return <details className="aura-feature-panel">
    <summary>Compare followed collections</summary>
    <p>Choose up to three. Prices are shown in each network’s currency.</p>
    <div className="aura-exhibition-controls">{collections.map(collection => <label key={key(collection)}>
      <input type="checkbox" checked={selected.includes(key(collection))} disabled={active.length >= 3 && !selected.includes(key(collection))} onChange={event => {
        const checked = event.target.checked;
        setSelected(current => checked ? [...current, key(collection)] : current.filter(id => id !== key(collection)));
      }} /> {collection.name || collection.contract.slice(0, 10)} · {getMarketplaceChain(collection.chainId).name}
    </label>)}</div>
    <div className="aura-guide-grid">{active.map(collection => {
      const feed = feeds[collection.chainId];
      const chain = getMarketplaceChain(collection.chainId);
      const matches = (entry: Entry) => entry.nftAddress?.toLowerCase() === collection.contract.toLowerCase();
      const listings = feed?.listings.filter(matches) ?? [];
      const prices = listings.flatMap(item => item.price && /^\d+$/.test(item.price) ? [BigInt(item.price)] : []);
      const floor = prices.length ? prices.reduce((lowest, price) => price < lowest ? price : lowest) : undefined;
      return <article className="aura-feature-panel" key={key(collection)}>
        <h3>{collection.name || collection.contract.slice(0, 10)}</h3><p>{chain.name}</p>
        {feed ? <><p>{listings.length} active listings</p><p>Lowest asking price: {floor === undefined ? "—" : `${formatEther(floor)} ${chain.currency}`}</p>
          <p>{feed.activity.filter(matches).length} sales in the recent feed</p><small>Checked {new Date(feed.checkedAt).toLocaleTimeString()}</small></>
          : <p>{feed === null ? "Market data unavailable." : "Checking market data…"}</p>}
      </article>;
    })}</div>
  </details>;
}
