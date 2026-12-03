import { siteUrl, supportEmail } from "@/lib/aura-discovery";
import { getMarketplaceChain, type MarketplaceChainId } from "@/lib/marketplace-chains";

export function NftReportLink({ chainId, contract, tokenId }: { chainId: MarketplaceChainId; contract: string; tokenId?: string }) {
  const item = tokenId === undefined
    ? `/collection/${chainId}/${contract}`
    : `/nft/${chainId}/${contract}/${tokenId}`;
  const subject = encodeURIComponent(tokenId === undefined ? "AURA collection report" : "AURA NFT report");
  const body = encodeURIComponent(`Page: ${siteUrl(item)}\nNetwork: ${getMarketplaceChain(chainId).name}\nContract: ${contract}\n\nWhat are you reporting?\n\nRelevant links or evidence:\n`);
  return <a className="royal-secondary-button" href={`mailto:${supportEmail}?subject=${subject}&body=${body}`}>
    {tokenId === undefined ? "Report collection by email" : "Report NFT by email"}
  </a>;
}
