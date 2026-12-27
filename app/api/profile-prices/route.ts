import { env } from "@runtime-env";
import { createPublicClient, erc1155Abi, erc721Abi, fallback, http, isAddress, type Address } from "viem";
import { parseCartId } from "@/lib/cart-listings";
import { marketplaceAbi } from "@/lib/marketplace-abi";
import { isMarketplaceChainId, isMarketplaceLive } from "@/lib/marketplace-chains";
import { mapLimit } from "@/lib/marketplace-index";
import { chainConfig, legacyChainConfig, type RuntimeEnv } from "@/lib/server-marketplace-config";

const polygonWeth = "0x7ceb23fd6bc0add59e62ac25578270cff1b9f619";

export async function POST(request: Request) {
  const data: unknown = await request.json().catch(() => null);
  if (!data || typeof data !== "object") return Response.json({ error: "Invalid request." }, { status: 400 });
  const { chainId, wallet, items } = data as Record<string, unknown>;
  if (typeof chainId !== "number" || !isMarketplaceChainId(chainId) || !isMarketplaceLive(chainId)
    || typeof wallet !== "string" || !isAddress(wallet, { strict: false })
    || !Array.isArray(items) || !items.length || items.length > 24) {
    return Response.json({ error: "Invalid wallet, network or items." }, { status: 400 });
  }
  const parsed = items.map((item: unknown) => {
    if (!item || typeof item !== "object") return null;
    const { id, edition } = item as Record<string, unknown>;
    if (typeof id !== "string" || typeof edition !== "boolean") return null;
    const token = parseCartId(id, chainId);
    if (!token) return null;
    return { ...token, id, edition };
  });
  if (parsed.some(item => !item)) return Response.json({ error: "Invalid NFT." }, { status: 400 });

  const runtime = env as unknown as RuntimeEnv;
  const config = chainConfig(runtime, chainId);
  const urls = [...new Set([config.rpcUrl, config.fallbackRpcUrl, config.chain.rpcUrl, chainId===137 ? "https://polygon.drpc.org" : undefined].filter((url): url is string => Boolean(url)))];
  const client = createPublicClient({
    transport: fallback(urls.map(url => http(url, { timeout: 2200, retryCount: 0, batch: true })), { retryCount: 0 }),
  });
  const markets = [config, legacyChainConfig(runtime, chainId)];
  const groups = await Promise.all(markets.map(async (market, index) => {
    const legacy = index === 1;
    if (!market || !isAddress(market.address, { strict: false })) {
      return parsed.flatMap(item => item ? [{ id: item.id, legacy, listings: [] }] : []);
    }
    const address = market.address as Address;
    const needsVersion = parsed.some(item => item?.edition) || (chainId === 137);
    const version = needsVersion
      ? await client.readContract({ address, abi: marketplaceAbi, functionName: "marketplaceVersion" }).catch(() => undefined)
      : undefined;
    return mapLimit(parsed, 12, async item => {
      if (!item || ((item.edition || chainId===137) && version === undefined)) return null;
      const { nftAddress, tokenId, edition, id } = item;
      const token = BigInt(tokenId);
      const args = [nftAddress, token] as const;
      const seller = wallet as Address;
      const base = { id, chainId, nftAddress, tokenId, seller, legacy, transactionHash: "0x", createdBlock: 0, updatedBlock: 0 };
      try {
        if (edition) {
          if ((version ?? 0n) < 4n) return { id, legacy, listings: [] };
          const listing = await client.readContract({ address, abi: marketplaceAbi, functionName: "getEditionListing", args: [...args, seller] });
          if (!listing.quantity || !listing.unitPrice) return { id, legacy, listings: [] };
          const [balance, approved] = await Promise.all([
            client.readContract({ address: nftAddress, abi: erc1155Abi, functionName: "balanceOf", args: [seller, token] }),
            client.readContract({ address: nftAddress, abi: erc1155Abi, functionName: "isApprovedForAll", args: [seller, address] }),
          ]);
          return { id, legacy, listings: balance && approved ? [{ ...base, tokenType: "ERC-1155", price: String(listing.unitPrice) }] : [] };
        }
        const checkWeth = chainId === 137 && (version ?? 0n) >= 6n;
        const [native, weth] = await Promise.all([
          client.readContract({ address, abi: marketplaceAbi, functionName: "getListing", args }),
          checkWeth ? client.readContract({ address, abi: marketplaceAbi, functionName: "getTokenListing", args }) : undefined,
        ]);
        const listings = [];
        if (native.price && native.seller.toLowerCase() === seller.toLowerCase()) listings.push({ ...base, price: String(native.price) });
        if (weth?.price && weth.seller.toLowerCase() === seller.toLowerCase() && weth.paymentToken.toLowerCase() === polygonWeth
          && await client.readContract({ address, abi: marketplaceAbi, functionName: "allowedPaymentTokens", args: [weth.paymentToken] })) {
          listings.push({ ...base, id: id + ":weth", currency: "WETH", price: String(weth.price) });
        }
        if (listings.length) {
          const [owner, operator] = await Promise.all([
            client.readContract({ address: nftAddress, abi: erc721Abi, functionName: "ownerOf", args: [token] }),
            client.readContract({ address: nftAddress, abi: erc721Abi, functionName: "isApprovedForAll", args: [seller, address] }),
          ]);
          if (owner.toLowerCase() !== seller.toLowerCase() || (!operator &&
            (await client.readContract({ address: nftAddress, abi: erc721Abi, functionName: "getApproved", args: [token] })).toLowerCase()
            !== address.toLowerCase())) return { id, legacy, listings: [] };
        }
        return { id, legacy, listings };
      } catch {
        return null;
      }
    });
  }));
  return Response.json({ quotes: groups.flat().filter(Boolean) }, { headers: { "cache-control": "no-store" } });
}
