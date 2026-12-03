import { maxUint256, type Address } from "viem";

export function parseCartId(id: string, chainId: number) {
  const match = /^(\d+):(0x[a-f0-9]{40}):(\d{1,78})$/i.exec(id);
  if (!match || Number(match[1]) !== chainId || BigInt(match[3]) > maxUint256) return null;
  return { nftAddress: match[2] as Address, tokenId: match[3] };
}

export async function fetchCartListings(chainId: number, legacy: boolean, ids: string[], signal?: AbortSignal) {
  const chunks = Array.from({ length: Math.max(1, Math.ceil(ids.length / 12)) }, (_, i) => ids.slice(i * 12, i * 12 + 12));
  const responses = await Promise.all(chunks.map(async chunk => {
    const params = new URLSearchParams({ chainId: String(chainId), view: "cart" });
    if (legacy) params.set("legacy", "1");
    chunk.forEach(id => params.append("id", id));
    const timeout = AbortSignal.timeout(12000);
    const response = await fetch(`/api/indexer?${params}`, { cache: "no-store", signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!response.ok) throw new Error("Cart verification is temporarily unavailable.");
    const data = await response.json() as {
      marketplaceAddress: Address; configured: boolean;
      listings: { id: string; chainId: number; nftAddress: Address; tokenId: string; seller: Address; price: string; transactionHash: Address; updatedBlock: number }[];
      issues: Record<string, string>;
    };
    return data;
  }));
  return { ...responses[0], listings: responses.flatMap(data => data.listings), issues: Object.assign({}, ...responses.map(data => data.issues)) as Record<string, string> };
}
