import type { Address } from "viem";
import { loadListingMarketplace } from "./prepare-listing";

// A failed lookup is not a negative allowlist result. Only use a server
// response for submission if it checked the same marketplace.
export async function checkPolygonWeth(
  read: (address: Address) => Promise<boolean>,
  market?: Address,
) {
  async function fromServer() {
    const response = await fetch("/api/polygon-weth", {
      cache: "no-store",
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) throw new Error("Polygon check failed");
    const data = await response.json();
    if (
      !data ||
      typeof data !== "object" ||
      !("allowed" in data) ||
      !("marketplaceAddress" in data) ||
      typeof data.marketplaceAddress !== "string" ||
      typeof data.allowed !== "boolean" ||
      !data.marketplaceAddress ||
      (market && data.marketplaceAddress.toLowerCase() !== market.toLowerCase())
    )
      throw new Error("Invalid marketplace response");
    return data.allowed;
  }
  if (market) return read(market).catch(fromServer);
  return fromServer().catch(async () =>
    read(await loadListingMarketplace(137)),
  );
}
