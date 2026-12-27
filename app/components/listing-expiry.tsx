"use client";
import { useEffect, useState } from "react";
import { useReadContract } from "wagmi";
import { type Address, zeroAddress } from "viem";
import { marketplaceAbi } from "@/lib/marketplace-abi";
import { loadListingMarketplace } from "@/lib/prepare-listing";
import type { MarketplaceChainId } from "@/lib/marketplace-chains";

export function deadline(value:string,version?:bigint) {
  if (!value) return 0n;
  if (!version || version < 10n) throw new Error("This marketplace cannot enforce an expiry date.");
  const time=Date.parse(value);
  if (!Number.isFinite(time) || time<=Date.now()) throw new Error("Choose a future listing expiry.");
  return BigInt(Math.floor(time/1000));
}

export function ExpiryField({chainId,market,value,change}:{
  chainId:MarketplaceChainId;market?:Address;value:string;change:(v:string)=>void;
}) {
  const [resolved,setResolved]=useState<Address>();
  useEffect(()=>{
    if (market) return;
    let active=true;
    void loadListingMarketplace(chainId).then(a=>{if(active)setResolved(a);}).catch(()=>{});
    return ()=>{active=false;};
  },[market,chainId]);
  const address=market??resolved;
  const {data:version}=useReadContract({address,abi:marketplaceAbi,functionName:"marketplaceVersion",chainId,query:{enabled:!!address}});
  if (!version || version<10n) return <p>Expiry · Until sold or cancelled. This marketplace has no automatic expiry.</p>;
  return <label style={{display:"grid",gap:6,marginBlock:12}}>Listing expiry (local time)
    <input type="datetime-local" className="royal-price-input" value={value} onChange={e=>change(e.target.value)}/>
    <small>{value ? "Applies to every listing in this submission." : "Leave blank to list until sold or cancelled."}</small>
    {value && <button type="button" onClick={()=>change("")}>Clear expiry</button>}
  </label>;
}

export function ExpiryLabel({market,chainId,nft,id,seller,kind,version}:{
  market:Address;chainId:MarketplaceChainId;nft:Address;id:bigint;seller:Address;kind:number;version?:bigint;
}) {
  const {data}=useReadContract({address:market,chainId,abi:marketplaceAbi,functionName:"listingExpiry",
    args:[nft,id,kind,seller??zeroAddress],query:{enabled:!!version&&version>=10n,refetchInterval:15000}});
  if(!version || (version>=10n && data===undefined)) return null;
  return <small style={{display:"block"}}>{data ? "Expires " + new Date(Number(data)*1000).toLocaleString() : "Until sold or cancelled"}</small>;
}
