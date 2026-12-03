"use client";

import { saveCartPrice, savedCartPrice } from "@/lib/cart-price";

import { fetchCartListings, parseCartId } from "@/lib/cart-listings";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { Search, ShoppingCart, Trash2 } from "lucide-react";
import { formatEther } from "viem";
import { marketplaceChains, type MarketplaceChainId } from "@/lib/marketplace-chains";
import { UsdEstimate } from "../components/usd-estimate";
import { matchesNftQuery } from "@/lib/nft-search";

type Listing={id:string;chainId:MarketplaceChainId;nftAddress:string;tokenId:string;price:string};
type Group={legacy:boolean;chainId:MarketplaceChainId;name:string;currency:string;ids:string[];listings:Listing[];loading:boolean;error:string;issues:Record<string,string>};

export default function CartPage(){
  const[groups,setGroups]=useState<Group[]>([]);
  const [ready, setReady] = useState(false);
  const[query,setQuery]=useState("");
  const [revision, refresh] = useState(0);
  const [reviewVersion, setReviewVersion] = useState(0);
  const [cartError, setCartError] = useState("");
  useEffect(()=>{
    const controller = new AbortController();
    let active=true;
    const initial=Object.values(marketplaceChains).flatMap(chain=>[false,true].flatMap(legacy=>{
      try{const value=JSON.parse(localStorage.getItem(`hoj-market-cart:${chain.id}${legacy?":legacy":""}`)??"[]") as unknown;
        const ids=Array.isArray(value)?value.filter((id):id is string=>typeof id==="string" && parseCartId(id, chain.id) !== null):[];
        return ids.length?[{legacy,chainId:chain.id as MarketplaceChainId,name:chain.name,currency:chain.currency,ids,listings:[],loading:true,error:"",issues:{}}]:[];
      }catch{return [];}
    }));
    queueMicrotask(()=>{if (active) { setGroups(initial); setReady(true); }});
    for (const group of initial) {
      const update = (patch: Partial<Group>) => {
        if (active) setGroups(current => current.map(item => item.chainId === group.chainId && item.legacy === group.legacy ? { ...item, ...patch } : item));
      };
      void fetchCartListings(group.chainId, group.legacy, group.ids, controller.signal)
        .then(data => update({ listings: data.listings as Listing[], issues: data.issues, loading: false }))
        .catch(() => update({ loading: false, error: "Listings couldn’t be checked. Select Refresh listings to try again." }));
    }
    return () => { active = false; controller.abort(); };
  },[revision]);
  function remove(chainId:MarketplaceChainId,legacy:boolean,id:string){
    const group = groups.find(item => item.chainId === chainId && item.legacy === legacy);
    if (!group) return;
    const ids = group.ids.filter(value => value !== id);
    try {
      const key = `hoj-market-cart:${chainId}${legacy ? ":legacy" : ""}`;
      saveCartPrice(key, id, null);
      localStorage.setItem(key, JSON.stringify(ids));
    } catch {
      setCartError("This browser couldn’t update your cart.");
      return;
    }
    setCartError("");
    setGroups(current => current.map(item => item === group
      ? {...item, ids, listings: item.listings.filter(listing => listing.id !== id)}
      : item
    ).filter(item => item.ids.length));
    window.dispatchEvent(new Event("hoj-cart-updated"));
  }
  function previousPrice(group: Group, listing: Listing) {
    void reviewVersion;
    return savedCartPrice(`hoj-market-cart:${group.chainId}${group.legacy ? ":legacy" : ""}`, listing.id);
  }
  const count=groups.reduce((sum,group)=>sum+group.ids.length,0);
  const visibleGroups=groups.map(group=>({...group,visibleIds:group.ids.filter(id=>{
    const listing=group.listings.find(item=>item.id===id);
    return matchesNftQuery(query,[group.name,listing?.nftAddress,listing?.tokenId,id]);
  })})).filter(group=>group.visibleIds.length);
  return <main className="hoj-cart-page"><header><span>MARKETPLACE CART</span><h1>Your cart</h1><p>{count} {count===1?"NFT":"NFTs"} saved for checkout. Purchases settle separately on each network.</p></header>
    {groups.length>0&&<button className="royal-view-all" onClick={() => refresh(value => value + 1)}>Refresh listings</button>}
    {cartError && <p role="alert">{cartError}</p>}
    {groups.length>0&&<label className="nft-inline-search"><Search size={17} aria-hidden="true"/><input type="search" value={query} onChange={event=>setQuery(event.target.value)} aria-label="Search NFTs in cart" placeholder="Search NFTs in cart"/></label>}
    {!ready?<p role="status">Opening your cart…</p>:groups.length===0?<section className="hoj-cart-empty"><ShoppingCart size={28}/><h2>Your cart is empty</h2><p>Find an NFT you love and add it here.</p><Link href="/market">Explore listed NFTs</Link></section>:visibleGroups.length===0?<section className="hoj-cart-empty"><Search size={28}/><h2>No matching NFTs</h2><p>Try a different network, contract or token ID.</p></section>:visibleGroups.map(group=><section className="hoj-cart-group" key={`${group.chainId}:${group.legacy}`}><div className="hoj-cart-group-heading"><h2>{group.name}</h2><strong>{group.listings.length?<>{formatEther(group.listings.reduce((sum,item)=>sum+BigInt(item.price),0n))} {group.currency}<UsdEstimate wei={group.listings.reduce((sum,item)=>sum+BigInt(item.price),0n)} currency={group.currency}/></>:""}</strong></div>
      {group.loading && <p role="status">Checking current listings…</p>}{group.error && <p role="status">{group.error}</p>}{group.visibleIds.map(id=>{const item=group.listings.find(listing=>listing.id===id);const identity = parseCartId(id, group.chainId);const old = savedCartPrice(`hoj-market-cart:${group.chainId}${group.legacy ? ":legacy" : ""}`, id);return <article key={id} className="hoj-cart-row"><div className="hoj-cart-row-art">{identity?<Image src={`/api/nft-image?${new URLSearchParams({chainId:String(group.chainId),contract:identity.nftAddress,tokenId:identity.tokenId})}`} alt="" width={56} height={56} unoptimized/>:<ShoppingCart size={20}/>}</div><div><strong>{identity ? `Token #${identity.tokenId}` : "Saved NFT"}</strong><small>{item ? item.nftAddress : group.issues[id] ?? (group.loading || group.error ? "Awaiting live verification" : "Listing unavailable")}</small>{item && old && /^\d+$/.test(old) && old !== item.price && <div>
        <p>Price changed from {formatEther(BigInt(old))} {group.currency}.</p>
        <button className="hoj-cart-accept-price" onClick={() => {
          try { saveCartPrice(`hoj-market-cart:${group.chainId}${group.legacy ? ":legacy" : ""}`, item.id, item.price); setReviewVersion(value => value + 1); setCartError(""); }
          catch { setCartError("This browser couldn’t save the price confirmation."); }
        }}>Accept new price</button>
      </div>}</div><span>{item?<>{formatEther(BigInt(item.price))} {group.currency}<UsdEstimate wei={item.price} currency={group.currency}/></>:old && /^\d+$/.test(old) ? `${formatEther(BigInt(old))} ${group.currency} · saved price` : "—"}</span><button onClick={()=>remove(group.chainId,group.legacy,id)} aria-label="Remove from cart"><Trash2 size={17}/></button></article>;})}
      {!group.loading && !group.error && group.listings.some(item => { if (!group.ids.includes(item.id)) return false; const old = previousPrice(group, item); return old === null || old === item.price; }) && <Link className="hoj-cart-checkout" href={`${group.legacy?"/legacy":"/market"}?chainId=${group.chainId}&cart=1`}>Review and checkout on {group.name}</Link>}
    </section>)}
  </main>;
}
