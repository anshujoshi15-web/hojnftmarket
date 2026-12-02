import { parseAbi, type Address, type PublicClient } from "viem";
import { marketplaceAbi } from "./marketplace-abi";

const ownershipAbi = parseAbi([
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function getApproved(uint256 tokenId) view returns (address)",
  "function isApprovedForAll(address owner, address operator) view returns (bool)",
]);

export async function checkNftPurchase(
  client: PublicClient,
  market: Address,
  item: { nftAddress: Address; tokenId: string; price: string; seller: Address },
) {
  const tokenId = BigInt(item.tokenId);
  const label = `NFT #${item.tokenId} (${item.nftAddress.slice(0, 8)}…)`;
  const [listing, owner] = await Promise.all([
    client.readContract({address: market, abi: marketplaceAbi, functionName: "getListing", args: [item.nftAddress, tokenId]}),
    client.readContract({address: item.nftAddress, abi: ownershipAbi, functionName: "ownerOf", args: [tokenId]}),
  ]).catch(() => { throw new Error(`Could not verify ${label}. Refresh the listing and try again.`); });
  if (!listing.price || listing.seller.toLowerCase() !== item.seller.toLowerCase() || owner.toLowerCase() !== listing.seller.toLowerCase()) {
    throw new Error(`${label} is no longer available from this seller. Refresh the listing.`);
  }
  if (listing.price !== BigInt(item.price)) {
    throw new Error(`The price of ${label} changed. Refresh and review the new price.`);
  }
  const [approved, approvedForAll] = await Promise.all([
    client.readContract({address: item.nftAddress, abi: ownershipAbi, functionName: "getApproved", args: [tokenId]}),
    client.readContract({address: item.nftAddress, abi: ownershipAbi, functionName: "isApprovedForAll", args: [owner, market]}),
  ]).catch(() => { throw new Error(`Could not verify transfer approval for ${label}. Try again shortly.`); });
  if (!approvedForAll && approved.toLowerCase() !== market.toLowerCase()) {
    throw new Error(`The seller’s transfer approval for ${label} is missing. This purchase can’t proceed.`);
  }
}
