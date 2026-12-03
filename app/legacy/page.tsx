import { Portal } from "../portal";

export default async function LegacyMarketPage({ searchParams }: { searchParams: Promise<{ cart?: string; chainId?: string }> }) {
  const { cart, chainId } = await searchParams;
  return <Portal view="market" legacy cartOnly={cart === "1"} initialChainId={Number(chainId)}/>;
}
