import type { Metadata } from "next";
import { siteUrl } from "@/lib/aura-discovery";
import { GuideGrid } from "./guide-grid";

export const metadata: Metadata = {
  title: "NFT Guides for Beginners",
  description: "Learn what NFTs are, how to create, buy and sell them, and how ERC-20, ERC-721 and ERC-1155 differ.",
  alternates: { canonical: siteUrl("/learn") },
};

export default function LearnPage() {
  return <main className="royal-page aura-learn">
    <h1>NFT guides for beginners</h1>
    <p>Learn how NFTs work, create your first collection, and use AURA to buy and sell.</p>
    <GuideGrid />
  </main>;
}
