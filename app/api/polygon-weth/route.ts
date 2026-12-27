import { env } from "@runtime-env";
import { createPublicClient, fallback, getAddress, http } from "viem";
import { marketplaceAbi, polygonWeth } from "@/lib/marketplace-abi";
import { chainConfig, type RuntimeEnv } from "@/lib/server-marketplace-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const config = chainConfig(env as unknown as RuntimeEnv, 137);
    const marketplaceAddress = getAddress(config.address);
    const urls = [
      ...new Set([
        config.rpcUrl,
        config.fallbackRpcUrl,
        config.chain.rpcUrl,
        "https://polygon.drpc.org",
      ]),
    ];
    const client = createPublicClient({
      transport: fallback(
        urls
          .filter((url): url is string => !!url)
          .map((url) => http(url, { timeout: 2000, retryCount: 0 })),
        { retryCount: 0 },
      ),
    });
    const allowed = await client.readContract({
      address: marketplaceAddress,
      abi: marketplaceAbi,
      functionName: "allowedPaymentTokens",
      args: [polygonWeth],
    });
    return Response.json({ marketplaceAddress, allowed }, { headers });
  } catch {
    return Response.json(
      { error: "Polygon check failed" },
      { status: 503, headers },
    );
  }
}
