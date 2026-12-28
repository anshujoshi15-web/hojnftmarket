"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Download, Image as Picture, Share2, X } from "lucide-react";
import { directIpfsImageUrl } from "../../lib/nft-media";
import styles from "./nft-share-card.module.css";

type Card = {
  title: string; collection?: string | null; network: string; token: string;
  image?: string | null; video?: string | null; fallback: string;
  checking?: boolean; edition?: boolean; sale?: string; floor?: string; listing?: string; complete: boolean; legacy: boolean;
};

async function loadImage(src: string) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.referrerPolicy = "no-referrer";
  img.src = src;
  await img.decode();
  return img;
}

async function artwork(card: Card) {
  const sources = [...new Set([card.image,card.fallback].filter((src):src is string=>!!src))];
  // The page can display a redirect that a CORS-enabled canvas cannot read.
  // Use Next's same-origin image optimizer for a bounded, exportable rendition.
  const candidates = new Set(sources);
  for (const src of sources) {
    const raw = src.startsWith("/api/nft-image?")
      ? new URL(src, location.origin).searchParams.get("source") : src;
    const remote = raw?.startsWith("https://") ? raw : directIpfsImageUrl(raw);
    if (remote) candidates.add("/_next/image?url="+encodeURIComponent(remote)+"&w=1080&q=75");
  }
  const images = Array.from(candidates, loadImage);
  // A resolver without a source can redirect to a cached provider rendition.
  // Optimize its public URL only if direct access fails.
  if (card.fallback.startsWith("/api/nft-image?")) {
    const resolver = "https://aura.thehouseofjoshi.com" + card.fallback;
    images.push(images[sources.indexOf(card.fallback)].catch(() =>
      loadImage("/_next/image?url="+encodeURIComponent(resolver)+"&w=1080&q=75")
    ));
  }
  if (card.video) {
    images.push(new Promise<HTMLImageElement>((resolve,reject)=>{
      const video=document.createElement("video");
      video.muted=true;
      video.crossOrigin="anonymous";
      video.onloadeddata=()=>{
        try {
          const frame=document.createElement("canvas");
          frame.width=video.videoWidth;
          frame.height=video.videoHeight;
          frame.getContext("2d")!.drawImage(video,0,0);
          resolve(loadImage(frame.toDataURL()));
        } catch { reject(); }
      };
      video.onerror=()=>reject();
      video.src=card.video!;
    }));
  }
  return Promise.any(images);
}

function render(card:Card, art:HTMLImageElement, crest:HTMLImageElement|null) {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=1200;
  const c=canvas.getContext("2d")!;
  const gold="#efcf8b", white="#fff8e9", ink="#0b090b";
  c.fillStyle=ink;
  c.fillRect(0,0,1200,1200);
  if(art) {
    c.save();
    c.filter="blur(52px)";
    c.globalAlpha=.36;
    c.drawImage(art,-130,-170,1460,1460);
    c.restore();
  }
  const shade=c.createLinearGradient(0,0,0,1200);
  shade.addColorStop(0,"#080609ed");
  shade.addColorStop(.4,"#0b090b12");
  shade.addColorStop(.73,"#0b090be8");
  shade.addColorStop(1,ink);
  c.fillStyle=shade;
  c.fillRect(0,0,1200,1200);

  function line(x:number,y:number,u:number,v:number) {
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke();
  }
  function diamond(x:number,y:number,r:number) {
    c.fillStyle=gold;c.beginPath();c.moveTo(x,y-r);c.lineTo(x+r*.6,y);
    c.lineTo(x,y+r);c.lineTo(x-r*.6,y);c.closePath();c.fill();
  }
  function text(value:string,x:number,y:number,width:number,size:number,serif=false,color=white,align:CanvasTextAlign="center") {
    c.fillStyle=color;c.textAlign=align;c.textBaseline="middle";
    let str=Array.from(value.trim()).slice(0,128).join("");
    do {
      c.font=serif?`normal ${size}px Georgia, serif`:`500 ${size}px Arial, sans-serif`;
      if(c.measureText(str).width<=width) break;
      size-=2;
    } while(size>=24);
    if(c.measureText(str).width>width) {
      const chars=Array.from(str);
      while(chars.length && c.measureText(chars.join("")+"…").width>width) chars.pop();
      str=chars.join("")+"…";
    }
    c.fillText(str,x,y);
  }

  c.strokeStyle="#c29c59";c.lineWidth=2;
  c.strokeRect(22,22,1156,1156);
  c.strokeStyle="#b6905055";c.strokeRect(32,32,1136,1136);
  for(const x of [32,1168]) for(const y of [32,1168]) diamond(x,y,11);
  if(crest)c.drawImage(crest,544,37,112,99.4);
  text(card.token,70,81,380,28,false,gold,"left");
  if(!crest)text("AURA",600,82,175,38,true,gold);
  text(card.network.toUpperCase(),1130,81,380,28,false,gold,"right");
  line(465,82,525,82);diamond(465,82,7);line(675,82,735,82);diamond(735,82,7);

  if(art) {
    const scale=Math.min(1036/art.naturalWidth,706/art.naturalHeight);
    const w=art.naturalWidth*scale,h=art.naturalHeight*scale,x=(1200-w)/2,y=500-h/2;
    c.save();c.shadowColor="#000a";c.shadowBlur=34;c.fillStyle=ink;c.fillRect(x,y,w,h);c.restore();
    c.drawImage(art,x,y,w,h);
    c.strokeStyle="#edcb84ad";c.strokeRect(x-8,y-8,w+16,h+16);
    c.strokeStyle=gold;c.lineWidth=4;
    for(const dx of [-1,1]) for(const dy of [-1,1]){
      const u=600+dx*(w/2+14),v=500+dy*(h/2+14);
      line(u,v,u-40*dx,v);line(u,v,u,v-40*dy);
    }
  }
  text(card.collection || card.network,600,906,1040,30,false,gold);
  text(card.title,600,963,1040,59,true);
  c.strokeStyle="#bc995d75";c.lineWidth=2;
  line(80,1010,1120,1010);
  const stats=[
    ["LAST SALE",card.sale],
    [card.edition?"FROM · PER EDITION":"LISTED PRICE",card.listing],
    [card.complete?"COLLECTION FLOOR":"OBSERVED LOW",card.floor],
  ].filter(([,v])=>v);
  if(card.listing && card.listing.length>20) stats.splice(0,stats.length,["LISTED PRICE"+(card.edition?" · PER EDITION":""),card.listing]);
  if(stats.length) {
    const width=1080/stats.length;
    stats.forEach(([label,value],i)=>{
      const x=60+width*(i+.5);
      if(i)line(x-width/2,1034,x-width/2,1100);
      text(label!,x,1042,width-24,23,false,gold);
      text(value!,x,1085,width-24,37);
    });
  } else text("A U R A    B Y    J O S H I",600,1063,950,32,true,gold);
  text("aura.thehouseofjoshi.com",600,1140,900,25,false,gold);
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(),"image/png"));
}

export function NftShareCard(card:Card) {
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" aria-label="Share NFT" title="Share NFT" aria-haspopup="dialog" onClick={()=>setOpen(true)}><Share2 size={16}/></button>
    {open && createPortal(<ShareDialog card={card} close={()=>setOpen(false)}/>,document.body)}
  </>;
}

function ShareDialog({card,close}:{card:Card;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [result,setPreview]=useState<{url:string;file:File;key:string}>();
  const media = useRef<{key:string;promise:Promise<HTMLImageElement>} | null>(null);
  const [status,setStatus]=useState("");
  const [attempt,retry]=useState(0);
  const key=JSON.stringify(card);
  const preview = result?.key === key ? result : undefined;
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  useEffect(()=>{
    let active=true,url="";
    const data:Card=JSON.parse(key);
    setPreview(undefined);
    setStatus("");
    const mediaKey=JSON.stringify([data.image,data.video,data.fallback,attempt]);
    if(media.current?.key!==mediaKey) media.current={key:mediaKey,promise:artwork(data)};
    const timer=window.setTimeout(()=>setStatus(data.checking?"Checking the listing price…":"Artwork is taking longer than usual."),9000);
    Promise.all([media.current.promise,loadImage("/aura-logo.svg").catch(()=>null)])
      .then(async ([art,crest])=>{
        if(!active || data.checking)return;
        const blob=await render(data,art,crest);
        if(!active)return;
        url=URL.createObjectURL(blob);
        setPreview({url,file:new File([blob],`AURA-${data.network}-${data.token.replace("#","")}.png`,{type:"image/png"}),key});
        setStatus("");
      }).catch(()=>{if(active)setStatus("Could not load the NFT artwork. Retry to create the card.");})
      .finally(()=>clearTimeout(timer));
    return ()=>{active=false;clearTimeout(timer);if(url)URL.revokeObjectURL(url);};
  },[key,attempt]);
  const link="https://aura.thehouseofjoshi.com"+location.pathname+(card.legacy?"?legacy=1":"");
  const url=encodeURIComponent(link),text=encodeURIComponent(card.title+" · AURA by Joshi");
  const targets=[
    ["X",`https://x.com/intent/tweet?text=${text}&url=${url}`],
    ["Telegram",`https://t.me/share/url?url=${url}&text=${text}`],
    ["Farcaster",`https://farcaster.xyz/~/compose?text=${text}&embeds[]=${url}`],
    ["Facebook",`https://www.facebook.com/sharer/sharer.php?u=${url}`],
  ];
  async function copy(image:boolean) {
    try {
      if(image && preview) await navigator.clipboard.write([new ClipboardItem({"image/png":preview.file})]);
      else await navigator.clipboard.writeText(link);
      setStatus(image?"Image copied.":"Link copied.");
    } catch { setStatus(image?"Copy blocked. Use Save image instead.":link); }
  }
  async function savePair() {
    if (!preview) return;
    const download = document.createElement("a");
    download.href = preview.url;
    download.download = preview.file.name;
    download.click();
    try {
      await navigator.clipboard.writeText(link);
      setStatus("Link copied. Attach the downloaded card and paste the AURA link.");
    } catch {
      setStatus("Attach the downloaded card and copy this link manually.");
    }
  }
  async function share() {
    if (!preview) return;
    const payload = { files: [preview.file], title: card.title, url: link };
    try {
      if (navigator.share && navigator.canShare?.(payload)) {
        await navigator.share(payload);
        return;
      }
    } catch (error) {
      if ((error as Error).name === "AbortError") return;
    }
    await savePair();
  }
  return <dialog ref={ref} className={styles.dialog} aria-labelledby="share-title"
    onCancel={close} onClick={e=>{if(e.target===ref.current)close();}}>
    <div className={styles.content}>
      <header><h2 id="share-title">Share card</h2><button aria-label="Close share card" onClick={close}><X size={19}/></button></header>
      {preview?<img src={preview.url} alt={card.title+" square AURA share card"}/>:<div className={styles.loading}>{status || (card.checking?"Checking listing price…":"Preparing your card…")}</div>}
      <button className={styles.pair} disabled={!preview} onClick={()=>void share()}><Share2 size={16}/>Share card + AURA link</button>
      <div className={styles.permalink}>{link}</div>
      <div className={styles.actions}>
        {preview&&<a download={preview.file.name} href={preview.url}><Download size={16}/>Save image</a>}
        <button disabled={!preview} onClick={()=>void copy(true)}><Picture size={16}/>Copy image</button>
        <button onClick={()=>void copy(false)}><Copy size={16}/>Copy link</button>

      </div>
      <div role="status">{preview && status}</div>
      {(!preview&&status)&&<button onClick={()=>retry(i=>i+1)}>Retry artwork</button>}
      <p>Share on social</p>
      <small>These links open a post with the NFT URL. Attach the downloaded card to include the exact image.</small>
      {preview && <div className={styles.actions}>{targets.map(([label,href])=><a key={label} href={href} onClick={()=>void savePair()} aria-disabled={!preview} target="_blank" rel="noopener noreferrer">{label} ↗</a>)}</div>}
    </div>
  </dialog>;
}
