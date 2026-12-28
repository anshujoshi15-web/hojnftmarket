import catalog from "./shib-magazine-catalog.json";
import { isShibMagazine, shibMagazine } from "./shib-magazine";

export const SHIB_MAGAZINE_CONTRACT = shibMagazine.contract;

// Each range is [first token, last token, newsletter registration block].
// On Shibarium, read totalSupply just before consecutive registration events
// (topic 0x3268643ac36919d06a0a71a861c9ac82c74dfc2335b08261a80921e3188374d0).
// Resolve those supply indexes with tokenByIndex and check the count against
// the span. Some issues restarted or closed early, leaving gaps in token IDs.
// Match to magazine.shib.io/magazine-editions/ by publication sequence and
// issue number (77 and 78 are reversed in the archive). Never extrapolate.
function issueForToken(chainId: number, contract: string, tokenId: string) {
  if (!isShibMagazine(chainId, contract) || !/^\d+$/.test(tokenId)) return;
  const id = Number(tokenId);
  if (!Number.isSafeInteger(id)) return;
  return catalog.find(issue => issue.ranges.some(([first, last]) => first <= id && id <= last));
}

export function shibMagazineEdition(chainId: number, contract: string, tokenId: string) {
  return issueForToken(chainId, contract, tokenId)?.edition ?? null;
}

export function magazineMetadata(chainId: number, contract: string, tokenId: string) {
  const issue = issueForToken(chainId, contract, tokenId);
  if (!issue) return null;
  const { edition, title, articleUrl } = issue;
  const params = new URLSearchParams({ chainId: String(chainId), contract, tokenId, edition: String(edition) });
  return {
    name: `The Shib #${edition} — ${title}`,
    collection: shibMagazine.name,
    description: `The Shib Magazine, edition ${edition}. Cover NFT #${tokenId} on Shibarium.`,
    externalUrl: articleUrl,
    imageUrl: `/api/nft-image?${params}`,
    videoUrl: null,
    traits: [{ type: "Edition", value: String(edition) }],
    metadataSource: "publisher-archive",
  };
}

export function officialShibMagazineCover(edition: number) {
  return catalog.find(issue => issue.edition === edition);
}
