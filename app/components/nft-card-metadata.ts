"use client";

import { useEffect, useRef, useState } from "react";

type Identity = { chainId: number; nftAddress: string; tokenId: string };
type Metadata = { name?: string | null; collection?: string | null; imageUrl?: string | null; videoUrl?: string | null };
export const cardMetadataKey = (item: Identity) => `${item.chainId}:${item.nftAddress.toLowerCase()}:${item.tokenId}`;

const cache = new Map<string, { expiry: number; value: Promise<Metadata | null> }>();
export function loadCardMetadata(item: Identity) {
  const key = cardMetadataKey(item);
  const now = Date.now();
  const existing = cache.get(key);
  if (existing && existing.expiry > now) return existing.value;
  if (cache.size >= 750) cache.delete(cache.keys().next().value!);
  const query = new URLSearchParams({ chainId: String(item.chainId), contract: item.nftAddress.toLowerCase(), tokenId: item.tokenId });
  const value = fetch(`/api/nft?${query}`, { signal: AbortSignal.timeout(8000) })
    .then(response => response.ok ? response.json() as Promise<Metadata> : null)
    .catch(() => null)
    .then(data => {
      if (!data && cache.get(key)?.value === value) cache.delete(key);
      return data;
    });
  cache.set(key, { expiry: now + 300000, value });
  return value;
}

export function useCardMetadata(item: Identity, enabled = true) {
  const ref = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ key: string; data: Metadata | null }>();
  const { chainId, nftAddress, tokenId } = item;
  const key = cardMetadataKey(item);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const load = () => void loadCardMetadata({ chainId, nftAddress, tokenId }).then(data => {
      if (active) setResult({ key, data });
    });
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      load();
      return () => { active = false; };
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); load(); }
    }, { rootMargin: "240px" });
    observer.observe(node);
    return () => { active = false; observer.disconnect(); };
  }, [chainId, nftAddress, tokenId, key, enabled]);
  return { ref, metadata: result?.key === key ? result.data : null, loaded: result?.key === key };
}
