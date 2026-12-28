"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, History } from "lucide-react";
import { formatEther } from "viem";
import { transactionUrl, type MarketplaceChainId } from "@/lib/marketplace-chains";
import { groupPriceHistory, type PriceHistoryPoint } from "@/lib/nft-price-history";
import { MARKETPLACE_REFRESH_INTERVAL, onMarketplaceUpdate } from "@/lib/marketplace-refresh";

type HistoryResponse = { points: PriceHistoryPoint[]; complete: boolean; warning: string | null };

export function NftPriceHistory({ chainId, contract, tokenId, refreshKey,legacy=false }: {
  chainId: MarketplaceChainId;
  contract: string;
  tokenId: string;
  refreshKey: number;
  legacy?:boolean;
}) {
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    let pending=false;
    const query = new URLSearchParams({ chainId: String(chainId), contract, tokenId });
    if(legacy)query.set("legacy","1");
    function refresh(){
      if(pending)return;
      pending=true;
      void fetch(`/api/nft-price-history?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const body = await response.json() as HistoryResponse;
        if (!response.ok && !body.warning) throw new Error("Price history is temporarily unavailable.");
        if(!controller.signal.aborted)setData(body);
      })
      .catch(error => {
        if (!controller.signal.aborted) setData(current=>({ points: current?.points??[], complete: false, warning: error instanceof Error ? error.message : "Price history is temporarily unavailable." }));
      })
      .finally(() => { pending=false;if (!controller.signal.aborted) setLoading(false); });
    }
    refresh();
    const timer=window.setInterval(()=>{if(!document.hidden)refresh();},MARKETPLACE_REFRESH_INTERVAL);
    const onFocus=()=>{if(!document.hidden)refresh();};
    window.addEventListener("focus",onFocus);
    const unsubscribe=onMarketplaceUpdate(updatedChain=>{if(updatedChain===chainId)refresh();});
    return () => {controller.abort();window.clearInterval(timer);window.removeEventListener("focus",onFocus);unsubscribe();};
  }, [chainId, contract, tokenId, refreshKey,legacy]);

  return <div className="royal-nft-panel royal-price-history-panel">
    <header><History size={16}/><span>Price history</span><small>HOJ marketplace</small></header>
    {loading ? <p>Loading verified marketplace prices…</p> : <>
      {data?.warning && <p role="status" className="royal-price-history-note">{data.warning}</p>}
      {data?.points.length ? <>
        <p className="royal-price-history-note">Listing prices are asking prices. Sale and accepted-offer amounts are transaction totals; an ERC-1155 sale may include multiple editions.</p>
        {groupPriceHistory(data.points).map(([symbol, points]) =>
          <PriceChart key={symbol} currency={symbol} points={points} />
        )}
        <div className="royal-price-history-list">
          {[...data.points].reverse().map(point => <a key={point.id} href={transactionUrl(chainId, point.transactionHash)} target="_blank" rel="noreferrer">
            <span>{point.eventType === "listed" ? "Listed" : point.eventType === "sold" ? "Sold" : "Offer accepted"}</span>
            <strong>{formatEther(BigInt(point.price))} {point.currency}</strong>
            <small>{point.timestamp ? new Date(point.timestamp * 1000).toLocaleDateString() : `Block ${point.blockNumber}`}</small>
            <ExternalLink size={13}/>
          </a>)}
        </div>
      </> : <p>No HOJ marketplace listing or sale prices have been recorded for this NFT yet.</p>}
    </>}
  </div>;
}

function PriceChart({currency, points}: {currency:string; points:PriceHistoryPoint[]}) {
  const chart = useMemo(() => {
    const values = points.map(point => Number(formatEther(BigInt(point.price))));
    if (!values.length || values.some(value => !Number.isFinite(value))) return null;
    const min = Math.min(...values), max = Math.max(...values);
    const span = max - min || Math.max(max * 0.1, 0.000001);
    const coordinates = values.map((value, index) => ({
      x: values.length === 1 ? 300 : 24 + index * 552 / (values.length - 1),
      y: 154 - (value - min) * 128 / span,
    }));
    const amounts = points.map(point => BigInt(point.price));
    const low = formatEther(amounts.reduce((a,b) => a < b ? a : b));
    const high = formatEther(amounts.reduce((a,b) => a > b ? a : b));
    return { min: low, max: high, coordinates, path: coordinates.map(({x,y}, index) => `${index ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ") };
  }, [points]);

  return chart && <div className="royal-price-history-chart" role="img" aria-label={`Recorded prices from ${chart.min} to ${chart.max} ${currency}`}>
          <svg viewBox="0 0 600 180" preserveAspectRatio="none" aria-hidden="true">
            <path d="M24 154 H576" className="royal-history-axis"/>
            <path d={chart.path} className="royal-history-line"/>
            {chart.coordinates.map((point, index) => <circle key={points[index].id} cx={point.x} cy={point.y} r="4" className="royal-history-dot"/>)}
          </svg>
          <div className="royal-price-history-range"><span>{chart.min} {currency}</span><span>{chart.max} {currency}</span></div>
        </div>;
}
