import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteName, siteUrl } from "@/lib/aura-discovery";
import { guideCover, nftGuides } from "@/lib/nft-guides";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return nftGuides.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const guide = nftGuides.find(item => item.slug === slug);
  if (!guide) notFound();
  const url = siteUrl(`/learn/${slug}`);
  return {
    title: guide.title,
    description: guide.description,
    alternates: { canonical: url },
    openGraph: { type: "article", title: guide.title, description: guide.description, url, images: [guideCover(guide)] },
    twitter: { card: "summary_large_image", title: guide.title, description: guide.description, images: [guideCover(guide)] },
  };
}

export default async function GuidePage({ params }: Props) {
  const { slug } = await params;
  const guide = nftGuides.find(item => item.slug === slug);
  if (!guide) notFound();
  const url = siteUrl(`/learn/${slug}`);
  const organization = { "@type": "Organization", name: siteName, url: siteUrl("/") };
  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    mainEntityOfPage: url,
    author: organization,
    publisher: organization,
    image: siteUrl(guideCover(guide)),
  };

  return <main className="royal-page aura-learn">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(article).replace(/</g, "\\u003c") }} />
    <nav aria-label="Breadcrumb"><Link href="/learn">← All NFT guides</Link></nav>
    <article>
      <h1>{guide.title}</h1>
      <p>{guide.description}</p>
      <Image className="aura-guide-hero" src={guideCover(guide)} alt="" width={960} height={540} sizes="(max-width: 900px) 100vw, 960px" preload />
      {guide.sections.map(([heading, body]) => <section key={heading}><h2>{heading}</h2><p>{body}</p></section>)}
      {slug === "erc-20-vs-erc-721-vs-erc-1155" && <section>
        <h2>Read the original standards</h2>
        <ul>{[20, 721, 1155, 2981].map(number => <li key={number}><a href={`https://eips.ethereum.org/EIPS/eip-${number}`}>ERC-{number} specification</a></li>)}</ul>
      </section>}
      <Link className="royal-view-all" href={guide.action[0]}>{guide.action[1]} →</Link>
    </article>
    <nav aria-label="Related NFT guides">
      <h2>Keep learning</h2>
      <ul>{nftGuides.filter(item => item.slug !== slug).map(item => <li key={item.slug}><Link href={`/learn/${item.slug}`}>{item.title}</Link></li>)}</ul>
    </nav>
  </main>;
}
