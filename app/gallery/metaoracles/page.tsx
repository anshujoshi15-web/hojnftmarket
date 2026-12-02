import type { Metadata } from "next";
import Link from "next/link";
import { FollowCollection } from "@/app/components/followed-collections";
import { siteUrl } from "@/lib/aura-discovery";
import { ExhibitionWorks } from "./works";

const contract = "0xf082c7f100281da1008893872186da487d6b41b0";
const title = "MetaOracles Exhibition";
const description = "Explore the MetaOracles NFT collection on Polygon.";

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: siteUrl("/gallery/metaoracles") },
  openGraph: { title, description },
};

export default function ExhibitionPage() {
  return <main className="royal-page aura-learn">
    <nav aria-label="Exhibition navigation"><Link href="/gallery">← Artist Spotlight</Link></nav>
    <h1>{title}</h1>
    <p>{description}</p>
    <div className="aura-exhibit-follow">
      <Link className="royal-view-all" href={`/collection/137/${contract}`}>View collection →</Link>
      <FollowCollection chainId={137} contract={contract} name="MetaOracles" />
    </div>
    <ExhibitionWorks contract={contract} />
  </main>;
}
