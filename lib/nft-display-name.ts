export function nftDisplayName(
  name: string | null | undefined,
  collection: string | null | undefined,
  tokenId: string,
): string {
  return name?.trim() || `${collection?.trim() || "Token"} #${tokenId}`;
}
