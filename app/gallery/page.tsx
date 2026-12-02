import type { Metadata } from "next";
import Link from "next/link";
import SpotlightGallery from "./spotlight-gallery";

const title = "Artist Spotlight · AURA by Joshi";
const description = "Explore featured NFT artworks and collections in AURA’s 3D gallery.";
const shareImage = { url: "/aura-marketplace-share.png", width: 1200, height: 630, alt: "AURA Multichain NFT Marketplace" };

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: "website", images: [shareImage] },
  twitter: { card: "summary_large_image", title, description, images: [shareImage] },
};

export default function GalleryPage() {
  return <>
    <section className="aura-learn aura-exhibition-index" aria-labelledby="aura-exhibitions">
      <h2 id="aura-exhibitions">Exhibitions</h2>
      <div className="aura-guide-grid">
        <article className="aura-guide-card"><div className="aura-guide-card-copy">
          <h3>MetaOracles</h3><p>Current exhibition · Polygon</p>
          <Link href="/gallery/metaoracles">Explore MetaOracles →</Link>
        </div></article>
        <article className="aura-guide-card"><div className="aura-guide-card-copy">
          <h3>Nastya’s MurMeow</h3><p>Past spotlight · 3D gallery</p>
          <Link href="#murmeow-gallery">Enter the gallery →</Link>
        </div></article>
      </div>
    </section>
    <div id="murmeow-gallery"><SpotlightGallery /></div>
  </>;
}
