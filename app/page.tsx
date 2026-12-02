import Link from "next/link";
import { nftGuides } from "@/lib/nft-guides";
import type { Metadata } from "next";
import DiscoverPage from "./discover-page";
import { homeStructuredData, siteDescription, siteName, siteUrl } from "@/lib/aura-discovery";
import { WebMcpTools } from "./components/web-mcp-tools";

export const metadata: Metadata = {
  title: `AURA · ${siteName}`,
  description: siteDescription,
  alternates: { canonical: siteUrl("/") },
};

export default function HomePage() {
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{
      __html: JSON.stringify(homeStructuredData).replace(/</g, "\\u003c"),
    }} />
    <WebMcpTools />
    <DiscoverPage>
      <section className="aura-learn" aria-labelledby="home-nft-guides">
        <h2 id="home-nft-guides">NFT guides for beginners</h2>
        <p>Learn how NFTs work, how to mint your first one, and how to buy and sell on AURA.</p>
        <div className="aura-learn-grid">
          {nftGuides.map(guide => <article key={guide.slug}>
            <h3><Link href={`/learn/${guide.slug}`}>{guide.title}</Link></h3>
            <p>{guide.description}</p>
          </article>)}
        </div>
        <Link href="/learn" className="royal-view-all">Browse the Learn hub →</Link>
      </section>
    </DiscoverPage>
  </>;
}
