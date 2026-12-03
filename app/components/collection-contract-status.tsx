"use client";

import { isAddress, parseAbi, zeroAddress } from "viem";
import { useReadContracts } from "wagmi";
import type { MarketplaceChainId } from "@/lib/marketplace-chains";

const erc165 = parseAbi(["function supportsInterface(bytes4 interfaceId) view returns (bool)"]);

export function CollectionContractStatus({ chainId, contract }: { chainId: MarketplaceChainId; contract: string }) {
  const valid = isAddress(contract, { strict: false });
  const address = valid ? contract : zeroAddress;
  const { data } = useReadContracts({
    contracts: [
      { chainId, address, abi: erc165, functionName: "supportsInterface", args: ["0x80ac58cd"] },
      { chainId, address, abi: erc165, functionName: "supportsInterface", args: ["0xd9b67a26"] },
    ],
    query: { enabled: valid, staleTime: 300_000 },
  });
  const standards = [data?.[0]?.result === true && "ERC-721", data?.[1]?.result === true && "ERC-1155"].filter(Boolean);
  if (!standards.length) return null;
  return <span className="royal-badge" title="The contract reported this NFT interface on chain. Creator identity is a separate check.">
    {standards.join(" / ")} · Checked onchain
  </span>;
}
