import { isMarketplaceChainId } from "@/lib/marketplace-chains";
import { origin, shareDb, type Share } from "@/lib/nft-share";
import { GET as metadata } from "../nft/route";
import { NextRequest } from "next/server";

export async function POST(request: NextRequest) {
  const source=request.headers.get("origin");
  if(!source || (source!==origin && source!==request.nextUrl.origin && request.headers.get("sec-fetch-site")!=="same-origin"))return new Response(null,{status:403});
  const params=request.nextUrl.searchParams;
  const chainId=Number(params.get("chainId")),contract=params.get("contract")?.toLowerCase()??"",tokenId=params.get("tokenId")??"";
  if(!isMarketplaceChainId(chainId)||!/^0x[a-f0-9]{40}$/.test(contract)||!/^(0|[1-9]\d{0,77})$/.test(tokenId)||BigInt(tokenId)>=2n**256n)
    return new Response(null,{status:400});
  const args=[chainId,contract,tokenId,Number(params.get("legacy")==="1")];
  const db=await shareDb();
  const lookup=()=>db.prepare("SELECT * FROM nft_links WHERE chainId=? AND contract=? AND tokenId=? AND legacy=?").bind(...args).first<Share>();
  let row=await lookup();
  if(!row){
    const query=new URLSearchParams({chainId:String(chainId),contract,tokenId});
    const url=origin+"/api/nft?"+query;
    const cached=await fetch(url,{signal:AbortSignal.timeout(5000),next:{revalidate:300}}).catch(()=>null);
    const response=cached?.ok ? cached : await metadata(new NextRequest(url));
    if(!response.ok)return new Response(null,{status:503});
    const nft=await response.json() as {collection?:string;name?:string};
    const name=[nft.collection,nft.name].find(v=>typeof v==="string" && v.trim())?.trim() || "NFT";
    const token=tokenId.length>10 ? tokenId.slice(-6) : tokenId;
    const title=(name.slice(0,65)+(name.endsWith("#"+token)?"":" #"+token));
    const base=title.toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,36).replace(/^-|-$/g,"")||"nft";
    const slug=base+"-"+crypto.randomUUID().slice(0,8);
    await db.batch([db.prepare("INSERT OR IGNORE INTO nft_links (slug,chainId,contract,tokenId,legacy,title) VALUES (?,?,?,?,?,?)").bind(slug,...args,title)]);
    row=await lookup();
  }
  return row?Response.json({slug:row.slug,title:row.title}):new Response(null,{status:503});
}
