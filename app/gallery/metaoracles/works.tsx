"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatEther } from "viem";

type Work = { tokenId: string; name: string; imageUrl: string; description?: string; traits?: { type: string; value: string }[] };
type Listing = { currency?: "WETH"; nftAddress: string; tokenId: string; price: string; legacy?: boolean };

export function ExhibitionWorks({ contract }: { contract: string }) {
  const [works, setWorks] = useState<Work[]>();
  const [listings, setListings] = useState<Listing[] | null>();
  const [revision, setRevision] = useState(0);
  const [listedOnly, setListedOnly] = useState(false);
  const [traitFilter, setTraitFilter] = useState("");
  const [selected, setSelected] = useState<Work>();
  const [tourIndex, setTourIndex] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/collection-nfts?chainId=137&contract=${contract}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Collection lookup failed");
        const data = await response.json() as { items?: Work[] };
        if (!controller.signal.aborted) {
          const items = data.items ?? [];
          setWorks(items);
          const token = new URLSearchParams(window.location.search).get("artwork");
          const match = items.find(work => work.tokenId === token);
          if (match) setSelected(match);
          else if (token && /^\d{1,78}$/.test(token)) {
            const query = new URLSearchParams({ chainId: "137", contract, tokenId: token });
            const item = await fetch(`/api/nft?${query}`, { signal: controller.signal });
            if (item.ok) {
              const nft = await item.json() as Partial<Work>;
              if (!controller.signal.aborted) setSelected({ tokenId: token, name: nft.name || `MetaOracles #${token}`, imageUrl: `/api/nft-image?${query}`, description: nft.description, traits: nft.traits });
            }
          }
        }
      } catch {
        if (!controller.signal.aborted) setWorks([]);
      }
    }
    async function checkListings() {
      try {
        const results = await Promise.allSettled([false, true].map(async legacy => {
          const response = await fetch(`/api/indexer?tokens=1&chainId=137&view=listings${legacy ? "&legacy=1" : ""}`, { cache: "no-store", signal: controller.signal });
          if (legacy && response.status === 404) return null;
          const data = await response.json() as { listings?: Listing[]; stale?: boolean; syncError?: string };
          if (!response.ok || data.stale || !Array.isArray(data.listings) || (data.syncError && !data.listings.length)) throw new Error("Listings unavailable");
          return data.listings.filter(item => item.nftAddress.toLowerCase() === contract.toLowerCase() && /^\d+$/.test(item.price) && BigInt(item.price) > 0n);
        }));
        const verified = results.flatMap(result => result.status==="fulfilled" && result.value ? result.value : []);
        if (!controller.signal.aborted) setListings(!verified.length && results.some(r=>r.status==="rejected") ? null : verified);
      } catch {
        if (!controller.signal.aborted) setListings(null);
      }
    }
    void load();
    void checkListings();
    return () => controller.abort();
  }, [contract, revision]);

  useEffect(() => {
    if (selected && !dialog.current?.open) dialog.current?.showModal();
  }, [selected]);

  const tour = works?.slice(0, 4) ?? [];
  function openWork(work: Work) {
    setSelected(work);
    setMessage("");
    const url = new URL(window.location.href);
    url.searchParams.set("artwork", work.tokenId);
    window.history.replaceState(window.history.state, "", url);
  }

  useEffect(() => {
    if (!playing || tourIndex === undefined || !works) return;
    const timer = window.setTimeout(() => {
      const next = tourIndex + 1;
      if (next >= Math.min(4, works.length)) { setPlaying(false); return; }
      setTourIndex(next);
      openWork(works[next]);
    }, 9000);
    return () => window.clearTimeout(timer);
  }, [playing, tourIndex, works]);

  function closePreview() {
    setSelected(undefined);
    setTourIndex(undefined);
    setPlaying(false);
    const url = new URL(window.location.href);
    url.searchParams.delete("artwork");
    window.history.replaceState(window.history.state, "", url);
  }

  async function shareWork(work: Work) {
    const url = new URL(window.location.href);
    url.searchParams.set("artwork", work.tokenId);
    try {
      if (navigator.share) await navigator.share({ title: work.name, url: url.href });
      else { await navigator.clipboard.writeText(url.href); setMessage("Artwork link copied."); }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setMessage("Copy the artwork link from the address bar.");
    }
  }

  if (!works) return <p role="status">Loading MetaOracles artwork…</p>;
  if (!works.length && !selected && !listedOnly) return <div><p>Artwork is currently unavailable.</p><button className="royal-view-all" onClick={() => {
    setWorks(undefined);
    setRevision(value => value + 1);
  }}>Retry artwork</button></div>;

  const byToken = new Map<string, Listing>();
  for (const item of listings ?? []) {
    const known = byToken.get(item.tokenId);
    if (!known || (known.currency===item.currency && BigInt(item.price) < BigInt(known.price))) byToken.set(item.tokenId, item);
  }
  const artwork = new Map(works.map(work => [work.tokenId, work]));
  const source = listedOnly ? [...byToken.keys()].map(tokenId => artwork.get(tokenId) ?? {
    tokenId, name: `MetaOracles #${tokenId}`,
    imageUrl: `/api/nft-image?chainId=137&contract=${contract}&tokenId=${tokenId}`,
  } as Work) : works;
  const traitLabel = (trait: { type: string; value: string }) => `${trait.type}: ${trait.value}`;
  const traits = [...new Set(works.flatMap(work => (work.traits ?? []).map(traitLabel)))].sort();
  const visible = source.filter(work => !traitFilter || work.traits?.some(trait => traitLabel(trait) === traitFilter));
  const itemHref = (work: Work) => `/nft/137/${contract}/${work.tokenId}${byToken.get(work.tokenId)?.legacy ? "?legacy=1" : ""}`;

  return <>
    <div className="aura-exhibition-controls">
      <button className="royal-view-all" disabled={!tour.length} onClick={() => { setTourIndex(0); setPlaying(true); openWork(tour[0]); }}>Start guided tour</button>
      <button className="royal-view-all" aria-pressed={!listedOnly} onClick={() => setListedOnly(false)}>All artwork</button>
      <button className="royal-view-all" aria-pressed={listedOnly} onClick={() => setListedOnly(true)}>Listed now</button>
      {traits.length > 0 && <label>Trait <select value={traitFilter} onChange={event => setTraitFilter(event.target.value)}>
        <option value="">All traits</option>{traits.map(trait => <option key={trait}>{trait}</option>)}
      </select></label>}
    </div>
    {listedOnly && listings === undefined && <p role="status">Checking listings…</p>}
    {listedOnly && listings === null && <p role="status">Listing availability could not be verified. <button className="royal-view-all" onClick={() => {setListings(undefined);setRevision(value => value + 1);}}>Retry</button></p>}
    {visible.length === 0 && (!listedOnly || Array.isArray(listings)) && <p>{traitFilter ? "No artwork matches this trait." : "No active listings found on AURA."}</p>}
    <div className="aura-guide-grid">{visible.map(work => {
      const listing = byToken.get(work.tokenId);
      return <article key={work.tokenId} className="aura-guide-card">
        <button className="aura-exhibition-open" onClick={() => openWork(work)} aria-label={`View ${work.name} full screen`}>
          <Image src={work.imageUrl} alt="" width={480} height={480} unoptimized className="aura-exhibition-art" />
        </button>
        <div className="aura-guide-card-copy"><h2>{work.name}</h2>
          {listing && <p>Listed at {formatEther(BigInt(listing.price))} {listing.currency ?? "POL"}</p>}
          <Link href={itemHref(work)}>View NFT →</Link>
        </div>
      </article>;
    })}</div>
    <dialog ref={dialog} className="market-art-preview aura-exhibition-dialog" aria-label={selected?.name ?? "Artwork preview"} onClose={closePreview}>
      {selected && <>
        <form method="dialog"><button className="market-preview-close" aria-label="Exit artwork preview">×</button></form>
        <Image src={selected.imageUrl} alt={selected.name} width={720} height={720} unoptimized />
        <h2>{selected.name}</h2>
        <p>{selected.description || (selected.traits ?? []).slice(0, 3).map(traitLabel).join(" · ") || `MetaOracles · Polygon · Token #${selected.tokenId}`}</p>
        <div className="aura-exhibition-controls">
          {tourIndex !== undefined && <>
            <span>Stop {tourIndex + 1} of {tour.length}</span>
            <button disabled={tourIndex === 0} onClick={() => {setTourIndex(tourIndex - 1);openWork(tour[tourIndex - 1]);}}>Previous</button>
            <button disabled={tourIndex + 1 >= tour.length} onClick={() => {setTourIndex(tourIndex + 1);openWork(tour[tourIndex + 1]);}}>Next</button>
            {tourIndex + 1 < tour.length && <button onClick={() => setPlaying(value => !value)}>{playing ? "Pause" : "Resume"}</button>}
            <button onClick={() => dialog.current?.close()}>Exit tour</button>
          </>}
          <button onClick={() => void shareWork(selected)}>Share artwork</button>
          <Link href={itemHref(selected)}>View NFT →</Link>
        </div>
        <p role="status">{message}</p>
      </>}
    </dialog>
  </>;
}
