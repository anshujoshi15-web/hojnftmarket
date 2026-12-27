// loadModule bundles these handlers together, isolating this mock from live configuration tests.
import { marketplaceChains } from "../../lib/marketplace-chains";
export { GET as getListings } from "../../app/api/indexer/route";
export { GET as getPriceHistory } from "../../app/api/nft-price-history/route";

for (const id of [1, 33139] as const) {
  Object.assign(marketplaceChains[id], { marketplaceStatus: "coming-soon" });
}
