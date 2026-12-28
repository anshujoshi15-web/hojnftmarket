import { cache } from "react";
import { notFound } from "next/navigation";
import { findShare, origin } from "@/lib/nft-share";
import { NftPage } from "../../nft-page";

type Props={params:Promise<{slug:string}>};
const read=cache(async (slug:string)=>(await findShare(slug))??notFound());
export async function generateMetadata({params}:Props){
  const row=await read((await params).slug);
  const url=origin+"/s/"+row.slug;
  const title=row.title+" · AURA by Joshi";
  const description="View the artwork, listing and traits on AURA.";
  const images=[{url:url+"/card",width:1200,height:1200,alt:title}];
  return {title,description,openGraph:{title,url,description,images},twitter:{card:"summary_large_image" as const,title,description,images}};
}
export default async function Page({params}:Props){
  const row=await read((await params).slug);
  return <NftPage key={row.slug} chainId={row.chainId} contract={row.contract} tokenId={row.tokenId} legacy={!!row.legacy}/>;
}
