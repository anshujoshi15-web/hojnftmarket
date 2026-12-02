import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { getMarketplaceChain, isMarketplaceChainId } from "@/lib/marketplace-chains";

export const metadata: Metadata = { title: "Collector Showcase", robots: { index: false, follow: true } };

export default async function ShowcasePage({ searchParams }: { searchParams: Promise<{ item?: string | string[] }> }) {
  const { item } = await searchParams;
  const cards = (Array.isArray(item) ? item : item ? [item] : []).slice(0, 6).flatMap(entry => {
    if (entry.length > 650) return [];
    try {
      const [id, note] = JSON.parse(entry);
      if (typeof id !== "string") return [];
      const [network, contract, tokenId, extra] = id.split(":");
      const chainId = Number(network);
      if (extra !== undefined || !isMarketplaceChainId(chainId) || !/^0x[a-f0-9]{40}$/i.test(contract) || !/^\d{1,78}$/.test(tokenId)) return [];
      return [{ id, chainId, contract, tokenId, note: typeof note === "string" ? note.slice(0, 100) : "" }];
    } catch { return []; }
  });
  return <main className="royal-page aura-learn">
    <h1>Collector showcase</h1>
    {cards.length ? <p>Selected NFTs from an AURA collector. Open a work to see its collection and onchain details. The selection does not indicate ownership.</p> : <p>Choose artwork from Saved to build a shareable showcase.</p>}
    <div className="aura-guide-grid">{cards.map((card, index) => <article key={`${card.id}:${index}`} className="aura-guide-card">
      <Image src={`/api/nft-image?chainId=${card.chainId}&contract=${card.contract}&tokenId=${card.tokenId}`} width={480} height={480} alt="" unoptimized className="aura-exhibition-art" />
      <div className="aura-guide-card-copy"><h2>NFT #{card.tokenId}</h2><p>{getMarketplaceChain(card.chainId).name}</p>{card.note && <p>{card.note}</p>}
        <Link href={`/nft/${card.chainId}/${card.contract}/${card.tokenId}`}>View NFT →</Link>
      </div>
    </article>)}</div>
    <Link className="royal-view-all" href="/favorites">Build a showcase from Saved →</Link>
  </main>;
}
