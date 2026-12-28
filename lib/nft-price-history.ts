import type { Activity } from "./marketplace-index";

export type PriceHistoryPoint = {
  id: string;
  eventType: "listed" | "sold" | "offer_accepted";
  price: string;
  currency: string;
  timestamp: number;
  blockNumber: number;
  logIndex: number;
  transactionHash: string;
  quantity: string | null;
};

export function toPriceHistoryPoints(events: (Activity & {scope?: string})[], nativeCurrency: string): PriceHistoryPoint[] {
  return events.flatMap(event => {
    if (!(["listed", "sold", "offer_accepted"] as string[]).includes(event.eventType) || !event.price) return [];
    try {
      const total = BigInt(event.price);
      if (total <= 0n) return [];
      return [{
        id: event.id,
        eventType: event.eventType as PriceHistoryPoint["eventType"],
        price: total.toString(),
        // Existing SQL rows encode the payment asset in the marketplace scope.
        currency: event.currency ?? (event.scope?.endsWith(":WETH") ? "WETH" : nativeCurrency),
        timestamp: event.timestamp,
        blockNumber: event.blockNumber,
        logIndex: event.logIndex,
        transactionHash: event.transactionHash,
        quantity: event.quantity ?? null,
      }];
    } catch { return []; }
  }).sort((a,b) => a.blockNumber-b.blockNumber || a.logIndex-b.logIndex);
}

export function groupPriceHistory(points: PriceHistoryPoint[]) {
  const groups = new Map<string, PriceHistoryPoint[]>();
  for (const point of points) {
    const group = groups.get(point.currency);
    if (group) group.push(point);
    else groups.set(point.currency, [point]);
  }
  return [...groups.entries()];
}
