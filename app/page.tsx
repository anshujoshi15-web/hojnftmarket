import Link from "next/link";
import { GuideGrid } from "./learn/guide-grid";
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
        <div className="aura-guide-heading">
          <div><h2 id="home-nft-guides">NFT guides for beginners</h2>
          <p>Learn how NFTs work, how to mint your first one, and how to buy and sell on AURA.</p></div>
          <Link href="/learn" className="royal-view-all">View all guides →</Link>
        </div>
        <GuideGrid />
      </section>
    </DiscoverPage>
  </>;
}
