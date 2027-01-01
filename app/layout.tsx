import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import "./responsive.css";
import "./aura-brand.css";
import "./aura-theme.css";
import "./item-viewer.css";
import "./buttons.css";
import { Web3Provider } from "./web3-provider";
import { GlobalFooter, GlobalHeader } from "./site-chrome";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return {
    metadataBase: new URL(`${protocol}://${host}`),
    title: "AURA · Aura by Joshi",
    description: "A premium, non-custodial NFT marketplace across Shibarium, Polygon, Base, Cronos, Arc, Robinhood Chain, and Zora. Experience elegance in digital collecting.",
    openGraph: { title: "AURA · Aura by Joshi", description: "Premium digital collectibles. Royal elegance. Chain-specific settlement.", images: [{ url:"/aura-marketplace-share.png", width:1200, height:630, alt:"AURA Multichain NFT Marketplace" }], type: "website" },
    twitter: { card: "summary_large_image", title: "AURA · Aura by Joshi", description: "The Premium Multichain NFT Marketplace", images: ["/aura-marketplace-share.png"] },
    icons: { icon: "/aura-mark.svg", apple: "/aura-mark.svg" },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: "#0A0A0A",
  colorScheme: "dark light",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try { if (localStorage.getItem("aura-theme") === "light") { document.documentElement.dataset.theme = "light"; document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#faf6ee"); } } catch {}` }} />
        {/* Google Fonts for Royal Typography */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Playfair+Display:wght@400;500;600;700&display=swap" rel="stylesheet" />
        {/* Google tag (gtag.js) */}
        <script async src="https://www.googletagmanager.com/gtag/js?id=G-VV75NFVYLR"></script>
        <script dangerouslySetInnerHTML={{ __html: `window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', 'G-VV75NFVYLR');` }} />
      </head>
      <body suppressHydrationWarning>
        <Web3Provider><GlobalHeader/><div className="aura-page-frame">{children}</div><GlobalFooter/></Web3Provider>
      </body>
    </html>
  );
}
