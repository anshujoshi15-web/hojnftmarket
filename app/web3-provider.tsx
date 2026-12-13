"use client";

import "@rainbow-me/rainbowkit/styles.css";
import { getDefaultConfig, lightTheme, midnightTheme, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { fallback, http, WagmiProvider } from "wagmi";
import { useAuraTheme } from "./theme";
import { defineChain } from "viem";
import { apeChain, base, bsc, cronos, mainnet, polygon, zora } from "viem/chains";

export const shibarium = defineChain({
  id: 109,
  name: "Shibarium",
  nativeCurrency: { name: "BONE", symbol: "BONE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.shibarium.shib.io"] } },
  blockExplorers: { default: { name: "ShibariumScan", url: "https://shibariumscan.io" } },
});

export const robinhood = defineChain({
  id: 4663,
  name: "Robinhood",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.chain.robinhood.com"] } },
  blockExplorers: { default: { name: "Robinhood Chain Explorer", url: "https://robinhoodchain.blockscout.com" } },
});

export const arc = defineChain({
  id: 5042,
  name: "Arc",
  nativeCurrency: { name: "USDC", symbol: "USDC", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.mainnet.arc.io"] } },
  blockExplorers: { default: { name: "Arc Explorer", url: "https://explorer.arc.io" } },
});

// Reown / WalletConnect project ID. Deployments may override this public ID with
// NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID without changing the application code.
const walletConnectProjectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID?.trim() || "759ee2e1089dc44422eeb690e541d43e";
export const supportedChains = [shibarium, mainnet, polygon, base, cronos, bsc, robinhood, zora, apeChain, arc] as const;
const transport = {
  [shibarium.id]: http(shibarium.rpcUrls.default.http[0]),
  [mainnet.id]: http(),
  [polygon.id]: fallback([
    http("https://polygon-bor-rpc.publicnode.com",{timeout:12_000,retryCount:1}),
    http("https://polygon.drpc.org",{timeout:12_000,retryCount:1}),
  ]),
  // Wallet reads and preflight simulations must survive a busy public Base RPC.
  [base.id]: fallback([
    http("https://base-rpc.publicnode.com",{timeout:12_000,retryCount:1}),
    http("https://mainnet.base.org",{timeout:12_000,retryCount:1}),
  ]),
  [cronos.id]: http(cronos.rpcUrls.default.http[0]),
  [bsc.id]: fallback([
    http("https://bsc-rpc.publicnode.com",{timeout:12_000,retryCount:1}),
    http("https://bsc-dataseed.bnbchain.org",{timeout:12_000,retryCount:1}),
  ]),
  [robinhood.id]: http(robinhood.rpcUrls.default.http[0]),
  [zora.id]: http(zora.rpcUrls.default.http[0]),
  [apeChain.id]: http(apeChain.rpcUrls.default.http[0]),
  [arc.id]: http(arc.rpcUrls.default.http[0]),
};

const config = getDefaultConfig({
  appName: "Aura by Joshi",
  appDescription: "Aura by Joshi, a multichain NFT marketplace",
  projectId: walletConnectProjectId,
  chains: supportedChains,
  transports: transport,
  ssr: true,
});

const walletThemes = {
  dark: midnightTheme({ accentColor: "#c88632", accentColorForeground: "#11110f", borderRadius: "none", overlayBlur: "small" }),
  light: lightTheme({ accentColor: "#ead9ad", accentColorForeground: "#38294a", borderRadius: "medium", overlayBlur: "small" }),
};

export function Web3Provider({ children }: { children: ReactNode }) {
  const theme = useAuraTheme();
  const [queryClient] = useState(() => new QueryClient());
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider
          initialChain={shibarium}
          modalSize="compact"
          theme={walletThemes[theme]}
        >
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
