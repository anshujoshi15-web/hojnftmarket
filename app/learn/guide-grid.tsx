import Image from "next/image";
import Link from "next/link";
import { guideCover, nftGuides } from "@/lib/nft-guides";

export function GuideGrid() {
  return <div className="aura-guide-grid">
    {nftGuides.map(guide => <article key={guide.slug}>
      <Link href={`/learn/${guide.slug}`} className="aura-guide-card">
        <Image src={guideCover(guide)} alt="" width={960} height={540}
          sizes="(max-width: 580px) 100vw, (max-width: 900px) 50vw, 33vw" />
        <div className="aura-guide-card-copy">
          <strong>{guide.title}</strong>
          <p>{guide.description}</p>
          <span aria-hidden="true">Read guide →</span>
        </div>
      </Link>
    </article>)}
  </div>;
}
