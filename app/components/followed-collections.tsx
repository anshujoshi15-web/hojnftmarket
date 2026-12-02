"use client";

import { CollectionComparison } from "./collection-comparison";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { getMarketplaceChain, isMarketplaceChainId, type MarketplaceChainId } from "@/lib/marketplace-chains";

import { parseNativeAmount } from "@/lib/marketplace-abi";
import { formatEther } from "viem";

const prefix="hoj:followed-collection:";
const changed="hoj:collection-follow-changed";
type Follow={chainId:MarketplaceChainId;contract:string;name?:string};
const keyFor=(chainId:number,contract:string)=>prefix+chainId+":"+contract.toLowerCase();
function subscribe(listener:()=>void){
  window.addEventListener("storage",listener);
  window.addEventListener(changed,listener);
  return()=>{window.removeEventListener("storage",listener);window.removeEventListener(changed,listener);};
}
function snapshot(){
  try{
    const items:Follow[]=[];
    for(const key of Object.keys(localStorage)){
      const match=key.match(/^hoj:followed-collection:(\d+):(0x[a-f0-9]{40})$/i);
      if(!match)continue;
      const chainId=Number(match[1]),value=localStorage.getItem(key);
      if(!value||value==="0"||!isMarketplaceChainId(chainId))continue;
      items.push({chainId,contract:match[2],name:value==="1"?undefined:value});
    }
    return JSON.stringify(items.sort((a,b)=>keyFor(a.chainId,a.contract).localeCompare(keyFor(b.chainId,b.contract))));
  }catch{return "[]";}
}
function useFollows(){
  return JSON.parse(useSyncExternalStore(subscribe,snapshot,()=>"[]")) as Follow[];
}
export function FollowCollection({chainId,contract,name}:Follow){
  const following=useFollows().some(item=>keyFor(item.chainId,item.contract)===keyFor(chainId,contract));
  return <button type="button" className="royal-view-all" aria-pressed={following} onClick={()=>{
    try{
      const key=keyFor(chainId,contract);
      if(following)localStorage.removeItem(key);
      else localStorage.setItem(key,name||"1");
      window.dispatchEvent(new Event(changed));
    }catch{/* This browser may block local storage. */}
  }}>{following?"Following":"Follow collection"}</button>;
}
type WatchListing = { id: string; nftAddress: string; tokenId: string; price: string };

function CollectionAlert({ item, listings, failed }: { item: Follow; listings?: WatchListing[]; failed: boolean }) {
  const key = `aura:watch-price:${item.chainId}:${item.contract}`;
  const [draft, setDraft] = useState("");
  const [target, setTarget] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key) ?? "";
      queueMicrotask(() => { setDraft(saved); setTarget(saved); });
    } catch {}
  }, [key]);
  const chain = getMarketplaceChain(item.chainId);
  let targetWei: bigint | undefined;
  try { if (target) targetWei = parseNativeAmount(target); } catch {}
  const matches = targetWei === undefined ? [] : (listings ?? []).filter(listing =>
    listing.nftAddress.toLowerCase() === item.contract.toLowerCase() && BigInt(listing.price) <= targetWei
  );
  return <div className="aura-watch-alert">
    <form onSubmit={event => {
      event.preventDefault();
      const value = draft.trim();
      try {
        if (value && parseNativeAmount(value) <= 0n) throw new Error("Invalid target");
      } catch { setStatus("Enter a positive target price."); return; }
      try {
        if (value) localStorage.setItem(key, value);
        else localStorage.removeItem(key);
        setTarget(value);
        setStatus(value ? "Price alert saved." : "Price alert cleared.");
      } catch { setStatus("This browser could not save the alert."); }
    }}>
      <label>Alert at or below ({chain.currency}) <input value={draft} onChange={event => setDraft(event.target.value)} inputMode="decimal" placeholder="Target price"/></label>
      <button type="submit">Save alert</button>
      {target && <button type="button" onClick={() => {
        try { localStorage.removeItem(key); setDraft(""); setTarget(""); setStatus("Price alert cleared."); }
        catch { setStatus("This browser could not clear the alert."); }
      }}>Clear</button>}
    </form>
    {status && <p role="status">{status}</p>}
    {target && <div aria-live="polite">
      <p>{failed ? "Couldn’t verify current listings. Try again shortly." : !listings ? "Checking listings…" : matches.length ? `${matches.length} listing(s) at or below ${target} ${chain.currency}` : "No matching listings right now."}</p>
      {matches.slice(0, 5).map(listing => <Link key={listing.id} href={`/nft/${item.chainId}/${item.contract}/${listing.tokenId}`}>NFT #{listing.tokenId} · {formatEther(BigInt(listing.price))} {chain.currency}</Link>)}
    </div>}
  </div>;
}

export function FollowedCollections(){
  const items=useFollows();
  const chainKeys = [...new Set(items.map(item => item.chainId))].sort().join(",");
  const [feeds, setFeeds] = useState<Record<number, WatchListing[] | null>>({});
  useEffect(() => {
    if (!chainKeys) return;
    const controller = new AbortController();
    let pending = false;
    async function check() {
      if (pending || document.hidden) return;
      pending = true;
      await Promise.all(chainKeys.split(",").map(async key => {
        const id = Number(key);
        let listings: WatchListing[] | null = null;
        try {
          const response = await fetch(`/api/indexer?chainId=${id}&view=listings`, {
            cache: "no-store",
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
          });
          const body = await response.json() as { stale?: boolean; syncError?: string; listings?: WatchListing[] };
          if (response.ok && !body.stale && !body.syncError && Array.isArray(body.listings)) {
            listings = body.listings.filter(listing => /^\d+$/.test(listing.price));
          }
        } catch {}
        if (!controller.signal.aborted) setFeeds(current => ({ ...current, [id]: listings }));
      }));
      pending = false;
    }
    void check();
    const timer = window.setInterval(check, 60000);
    document.addEventListener("visibilitychange", check);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [chainKeys]);
  return <section className="hoj-followed-collections" aria-labelledby="followed-collections-title">
    <h2 id="followed-collections-title">Followed collections</h2>
    <p>Follows and price targets are saved in this browser. Current marketplace listings are checked while this page is open.</p>
    {items.length?<ul>{items.map(item=><li key={keyFor(item.chainId,item.contract)}>
      <Link href={`/collection/${item.chainId}/${item.contract}`}>{item.name||`${item.contract.slice(0,6)}…${item.contract.slice(-4)}`} · {getMarketplaceChain(item.chainId).name}</Link>
      <FollowCollection {...item}/>
      <CollectionAlert item={item} listings={feeds[item.chainId] ?? undefined} failed={feeds[item.chainId] === null}/>
    </li>)}</ul>:<p>Follow a collection from Discover or its collection page to find it here.</p>}
    <CollectionComparison collections={items} />
  </section>;
}
