import { env } from "@runtime-env";
import { createPublicClient, erc721Abi, fallback, getAddress, http, type Address } from "viem";
import { isMarketplaceChainId } from "@/lib/marketplace-chains";
import { chainConfig, type RuntimeEnv } from "@/lib/server-marketplace-config";
import { isShibMagazine, shibMagazine } from "@/lib/shib-magazine";

export const dynamic = "force-dynamic";

type ExplorerToken = {
  name?: string;
  symbol?: string;
  total_supply?: string;
  decimals?: number;
  type?: string;
};

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const chainId = Number(query.get("chainId"));
  if (!isMarketplaceChainId(chainId)) {
    return Response.json({ error: "Unsupported chain." }, { status: 400 });
  }

  let address: Address;
  try {
    address = getAddress(query.get("contract") ?? "");
  } catch {
    return Response.json({ error: "A valid contract address is required." }, { status: 400 });
  }

  const runtime = env as unknown as RuntimeEnv & Record<string, string | undefined>;
  const { chain, rpcUrl, fallbackRpcUrl } = chainConfig(runtime, chainId);
  const apiUrl = (runtime[`${chain.slug.toUpperCase()}_EXPLORER_API_URL`] || chain.explorerApiUrl).replace(/\/+$/, "");
  const explorer = await fetch(`${apiUrl}/tokens/${address}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(3500),
    next: { revalidate: 3600 },
  }).then(response => response.ok ? response.json() as Promise<ExplorerToken> : null).catch(() => null);

  let name = isShibMagazine(chainId, address) ? shibMagazine.name : explorer?.name?.trim();
  if (!name) {
    const urls = [...new Set([rpcUrl, fallbackRpcUrl, chain.rpcUrl].filter((url): url is string => !!url))];
    const client = createPublicClient({
      transport: fallback(urls.map(url => http(url, { timeout: 2500, retryCount: 0 })), { retryCount: 0 }),
    });
    name = await client.readContract({ address, abi: erc721Abi, functionName: "name" })
      .then(value => value.trim()).catch(() => undefined);
  }

  return Response.json({
    address,
    name: name || null,
    symbol: explorer?.symbol || null,
    totalSupply: explorer?.total_supply || null,
    decimals: explorer?.decimals ?? null,
    type: explorer?.type || "ERC-721",
    explorerUrl: `${chain.explorerUrl}/token/${address}`,
  }, { headers: { "Cache-Control": name ? "public, max-age=600, s-maxage=3600" : "no-store" } });
}
