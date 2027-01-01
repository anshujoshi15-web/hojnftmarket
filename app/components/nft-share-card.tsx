"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Download, Image as Picture, Share2, X } from "lucide-react";
import { directIpfsImageUrl } from "../../lib/nft-media";
import { royalFrame, cardTitle } from "../../lib/royal-card";
import { nftCaption } from "../../lib/nft-caption";
import styles from "./nft-share-card.module.css";

type Card = {
  traits?: {type:string;value:string}[];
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

async function render(card:Card, art:HTMLImageElement, crest:HTMLImageElement|null) {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=1200;
  const c=canvas.getContext("2d")!;
  const gold="#f4cf8d", white="#fff8e9";
  const frame=await loadImage("data:image/svg+xml;charset=utf-8,"+encodeURIComponent(royalFrame));
  c.drawImage(frame,0,0);
  const scale=Math.min(824/art.naturalWidth,824/art.naturalHeight);
  const w=art.naturalWidth*scale,h=art.naturalHeight*scale;
  c.drawImage(art,600-w/2,462-h/2,w,h);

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

  if(crest)c.drawImage(crest,50,951,144,128);
  else text("AURA",122,1020,145,40,true,gold);
  const title=cardTitle(card.collection,card.title,card.token);
  const value=card.listing || card.sale || card.floor;
  const label=card.listing ? (card.edition?"FROM · PER EDITION":"LISTED PRICE") :
    card.sale?"LAST SALE":card.complete?"COLLECTION FLOOR":"OBSERVED LOW";
  text(card.network.toUpperCase(),250,979,500,26,false,gold,"left");
  text(title,250,1044,value?535:890,54,true,white,"left");
  if(value){
    text(label,1142,979,345,24,false,gold,"right");
    text(value,1142,1044,345,48,false,white,"right");
  }
  const secondary=[card.listing && card.sale && "Last sale  "+card.sale,
    (card.listing||card.sale) && card.floor && (card.complete?"Floor  ":"Observed low  ")+card.floor].filter(Boolean).join("    ·    ");
  text("aura.thehouseofjoshi.com",secondary?58:600,1146,500,25,false,gold,secondary?"left":"center");
  if(secondary)text(secondary,1142,1146,690,24,false,white,"right");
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
  const [short,setShort]=useState<{slug:string;title:string}>();
  const [failed,setFailed]=useState(false);
  const [generation,regenerate]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    const params=new URL(card.fallback,location.origin).searchParams;
    if(card.legacy)params.set("legacy","1");
    setFailed(false);
    fetch("/api/share?"+params,{method:"POST",signal:controller.signal})
      .then(response=>{if(!response.ok)throw new Error();return response.json() as Promise<{slug:string;title:string}>;})
      .then(value=>{if(!controller.signal.aborted)setShort(value);})
      .catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[card.fallback,card.legacy,generation]);
  const link=short?"https://aura.thehouseofjoshi.com/s/"+short.slug:"";
  const [draft,setDraft]=useState<string>();
  const caption=draft ?? nftCaption(card);
  const post=[caption.trim(),link].filter(Boolean).join("\n");
  const url=encodeURIComponent(link),text=encodeURIComponent(caption.trim());
  async function copyPost(){
    try { await navigator.clipboard.writeText(post); setStatus("Post and link copied."); }
    catch { setStatus("Select the caption and copy the link below."); }
  }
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
  async function share() {
    if(!short)return;
    try {
      if(navigator.share){
        await navigator.share({title:short.title,text:caption.trim(),url:link});
        return;
      }
    } catch(error){if((error as Error).name==="AbortError")return;}
    await copyPost();
  }
  return <dialog ref={ref} className={styles.dialog} aria-labelledby="share-title"
    onCancel={close} onClick={e=>{if(e.target===ref.current)close();}}>
    <div className={styles.content}>
      <header><h2 id="share-title">Share card</h2><button aria-label="Close share card" onClick={close}><X size={19}/></button></header>
      {preview?<div className={styles.stage} onPointerMove={e=>{
        if(e.pointerType==="touch")return;
        const el=e.currentTarget,rect=el.getBoundingClientRect();
        const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height;
        el.style.setProperty("--yaw",(x-.5)*22+"deg");
        el.style.setProperty("--pitch",(.5-y)*18+"deg");
        el.style.setProperty("--light",x*100+"% "+y*100+"%");
      }} onPointerLeave={e=>{
        for(const key of ["--yaw","--pitch","--light"])e.currentTarget.style.removeProperty(key);
      }}>
        <div className={styles.foil}><img src={preview.url} alt={card.title+" square AURA share card"}/></div>
      </div>:<div className={styles.loading}>{status || (card.checking?"Checking listing price…":"Preparing your card…")}</div>}
      <label className={styles.caption}>Post caption
        <textarea rows={4} value={caption} maxLength={220} onChange={e=>setDraft(e.target.value)}/>
      </label>
      <div className={styles.actions}>
        <button className={styles.pair} disabled={!short||card.checking} onClick={()=>void share()}><Share2 size={16}/>Share post</button>
        <button disabled={!short||card.checking} onClick={()=>void copyPost()}><Copy size={16}/>Copy post</button>
        {draft!==undefined&&<button onClick={()=>setDraft(undefined)}>Reset caption</button>}
      </div>
      {short&&!card.checking&&<div className={styles.actions}>{targets.map(([label,href])=><a key={label} href={href} target="_blank" rel="noopener noreferrer">{label} ↗</a>)}</div>}
      <small>The AURA link adds one card where previews are supported. For Facebook, copy the post first.</small>
      <div className={styles.permalink}>{short?<a href={link} title={link}>{short.title}</a>:failed?<button onClick={()=>regenerate(n=>n+1)}>Retry short link</button>:"Creating short link…"}</div>
      <div className={styles.actions}>
        {preview&&<a download={preview.file.name} href={preview.url}><Download size={16}/>Save image</a>}
        <button disabled={!preview} onClick={()=>void copy(true)}><Picture size={16}/>Copy image</button>
        <button disabled={!short} onClick={()=>void copy(false)}><Copy size={16}/>Copy link</button>

      </div>
      <div role="status">{status}</div>
      {(!preview&&status)&&<button onClick={()=>retry(i=>i+1)}>Retry artwork</button>}
    </div>
  </dialog>;
}
