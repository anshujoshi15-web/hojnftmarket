import { siteUrl, supportEmail } from "@/lib/aura-discovery";
import { getMarketplaceChain, type MarketplaceChainId } from "@/lib/marketplace-chains";

export function NftReportLink({ chainId, contract, tokenId, compact = false }: { chainId: MarketplaceChainId; contract: string; tokenId?: string; compact?: boolean }) {
  const item = tokenId === undefined
    ? `/collection/${chainId}/${contract}`
    : `/nft/${chainId}/${contract}/${tokenId}`;
  const subject = encodeURIComponent(tokenId === undefined ? "AURA collection report" : "AURA NFT report");
  const body = encodeURIComponent(`Page: ${siteUrl(item)}\nNetwork: ${getMarketplaceChain(chainId).name}\nContract: ${contract}\n\nWhat are you reporting?\n\nRelevant links or evidence:\n`);
  const label = tokenId === undefined ? "Report collection by email" : "Report NFT by email";
  return <a className="royal-secondary-button" aria-label={label} href={`mailto:${supportEmail}?subject=${subject}&body=${body}`}>
    {compact ? "Report" : label}
  </a>;
}
