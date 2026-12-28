import type { Metadata } from "next";
import { getMarketplaceChain, isMarketplaceChainId } from "@/lib/marketplace-chains";
import { NftPage } from "../../../../nft-page";

type Props = {params:Promise<{chainId:string;contract:string;tokenId:string}>;searchParams:Promise<{from?:string;manage?:string}>};

export async function generateMetadata({params, searchParams}: Props): Promise<Metadata> {
  const [{chainId, contract, tokenId}, query] = await Promise.all([params, searchParams]);
  if (!isMarketplaceChainId(Number(chainId)) || !/^0x[0-9a-f]{40}$/i.test(contract) || !/^\d{1,78}$/.test(tokenId)) return {};
  const base = "https://aura.thehouseofjoshi.com";
  const url = base + "/nft/" + chainId + "/" + contract + "/" + tokenId;
  const title = "NFT #" + tokenId + " · " + getMarketplaceChain(chainId).name + " · AURA";
  const description = "View the artwork, traits and latest listing on AURA by Joshi.";
  const image = base + "/api/nft-image?" + new URLSearchParams({chainId, contract, tokenId});
  return {
    title, description, alternates: {canonical: url},
    openGraph: {type: "website", url, title, description, images: [{url: image, alt: title}]},
    twitter: {card: "summary_large_image", title, description, images: [image]},
  };
}

export default async function Page({params,searchParams}:Props){
  const value=await params;
  const query=await searchParams;
  return <NftPage key={`${value.chainId}:${value.contract}:${value.tokenId}:${query.manage??"0"}`} chainId={Number(value.chainId)} contract={value.contract} tokenId={value.tokenId} legacy={query.manage==="1"} returnTo={query.from==="profile"?"/profile":"/market"}/>;
}
