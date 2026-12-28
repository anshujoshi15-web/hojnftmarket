import { readFile } from "node:fs/promises";
import { royalFrame } from "@/lib/royal-card";
import { ImageResponse } from "next/og";
import { formatEther } from "viem";
import { findShare, origin, type Share } from "@/lib/nft-share";
import { getMarketplaceChain } from "@/lib/marketplace-chains";

type Listing={nftAddress:string;tokenId:string;price:string;currency?:string;tokenType?:string};
async function price(row:Share) {
  const response=await fetch(origin+"/api/indexer?chainId="+row.chainId+(row.legacy?"&legacy=1":""),{cache:"no-store",signal:AbortSignal.timeout(4500)});
  if(!response.ok)return;
  const index=await response.json() as {stale?:boolean;tokenListings?:Listing[];listings?:Listing[]};
  if(index.stale)return;
  const prices:Listing[]=[...(index.tokenListings??[]),...(index.listings??[])];
  const matches=prices.filter(item=>item.nftAddress.toLowerCase()===row.contract && item.tokenId===row.tokenId && BigInt(item.price)>0n);
  const first=matches[0];
  if(!first)return;
  const low=matches.filter(item=>item.currency===first.currency).reduce((a,b)=>BigInt(a.price)<BigInt(b.price)?a:b);
  return formatEther(BigInt(low.price))+" "+(low.currency||getMarketplaceChain(row.chainId).currency)+(low.tokenType==="ERC-1155"?" / edition":"");
}

export async function GET(_:Request,{params}:{params:Promise<{slug:string}>}){
  const row=await findShare((await params).slug);
  if(!row)return new Response(null,{status:404});
  const query=new URLSearchParams({chainId:String(row.chainId),contract:row.contract,tokenId:row.tokenId});
  const image=origin+"/api/nft-image?"+query;
  const optimized=origin+"/_next/image?url="+encodeURIComponent(image)+"&w=1080&q=75";
  const [art,listing]=await Promise.all([
    fetch(optimized,{headers:{Accept:"image/jpeg,image/png"},signal:AbortSignal.timeout(12000)}).catch(()=>null),
    price(row).catch(()=>undefined)
  ]);
  if(!art?.ok)return Response.redirect(image,302);
  const src="data:"+art.headers.get("content-type")+";base64,"+Buffer.from(await art.arrayBuffer()).toString("base64");
  const gold="#f4cf8d";
  const frame="data:image/svg+xml;base64,"+Buffer.from(royalFrame).toString("base64");
  // Use the embedded PNG and the same viewBox as the official SVG lockup.
  const svg=await readFile(process.cwd()+"/public/aura-logo.svg","utf8");
  const logo=svg.match(/data:image\/png;base64,[A-Za-z0-9+/=]+/)?.[0];
  const width=listing?535:888;
  const size=Math.max(24,Math.min(52,Math.floor(width*1.78/row.title.length)));
  return new ImageResponse(
    <div style={{display:"flex",width:1200,height:1200,background:"#100e1a",color:"#fff8e9"}}>
      <img alt="" src={frame} width={1200} height={1200} style={{position:"absolute",left:0,top:0}}/>
      <img alt="" src={src} width={824} height={824} style={{position:"absolute",left:188,top:50,objectFit:"contain"}}/>
      {logo && <div style={{display:"flex",position:"absolute",left:50,top:951,width:144,height:128,overflow:"hidden"}}>
        <img alt="" src={logo} width={276} height={184} style={{position:"absolute",left:-66,top:-23}}/>
      </div>}
      <div style={{display:"flex",position:"absolute",left:250,top:960,fontSize:26,letterSpacing:3,color:gold}}>{getMarketplaceChain(row.chainId).name.toUpperCase()}</div>
      <div style={{display:"flex",position:"absolute",left:250,top:995,width,height:94,alignItems:"center",fontWeight:700,fontSize:size,lineHeight:1.1,overflow:"hidden",wordBreak:"break-word"}}>{row.title}</div>
      {listing && <div style={{display:"flex",position:"absolute",right:58,top:960,fontSize:24,letterSpacing:2,color:gold}}>LISTED PRICE</div>}
      {listing && <div style={{display:"flex",position:"absolute",right:58,top:995,height:94,alignItems:"center",fontSize:Math.min(48,Math.floor(580/listing.length))}}>{listing}</div>}
      <div style={{display:"flex",position:"absolute",left:0,top:1127,width:1200,justifyContent:"center",color:gold,fontSize:25}}>aura.thehouseofjoshi.com</div>
    </div>,
    {width:1200,height:1200,headers:{"Cache-Control":"public, max-age=60, s-maxage=120"}}
  );
}
