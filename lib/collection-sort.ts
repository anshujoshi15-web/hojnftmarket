import type { IndexedOffer } from "./marketplace-abi";

export const collectionSorts = {
  price: "Price low to high", price_desc: "Price high to low",
  rare: "Most rare", common: "Least rare", recent: "Recently listed",
  highSale: "Highest last sale", lowSale: "Lowest last sale", offer: "Top offer",
  transfer: "Recently transferred", created: "Recently created", oldest: "Oldest", sold: "Recently sold",
};

type Item = { listing: {tokenId:string; price:string; createdBlock:number}; traits:{type:string; value:string}[] };
type Event = {tokenId:string|null; eventType:string; blockNumber:number; logIndex:number; price:string|null};
export type History = Record<string, {created?:number; transfer?:number}>;

export function collectionOrder(items:Item[], events:Event[], offers:IndexedOffer[], history:History, mode:string) {
  const sales = new Map<string,Event>();
  const bids = new Map<string,bigint>();
  for (const e of events) {
    if (!e.tokenId || !["sold","offer_accepted"].includes(e.eventType)) continue;
    const last = sales.get(e.tokenId);
    if (!last || e.blockNumber > last.blockNumber || (e.blockNumber === last.blockNumber && e.logIndex > last.logIndex))
      sales.set(e.tokenId,e);
  }
  for (const o of offers) {
    if (o.status !== "active" || (o.expiresAt && o.expiresAt <= Date.now()/1000)) continue;
    if (BigInt(o.amount) > (bids.get(o.tokenId) ?? 0n)) bids.set(o.tokenId,BigInt(o.amount));
  }
  const counts = new Map<string,number>();
  const traits = new Map<string,Set<string>>();
  if (mode === "rare" || mode === "common") {
    for (const item of items) if (item.traits?.length)
      traits.set(item.listing.tokenId, new Set(item.traits.map(t => JSON.stringify([t.type,t.value]))));
    for (const keys of traits.values()) for (const key of keys) counts.set(key,(counts.get(key) ?? 0)+1);
  }
  function score({listing}:Item) {
    const id = listing.tokenId;
    const last = sales.get(id);
    switch (mode) {
      case "price": case "price_desc": return BigInt(listing.price);
      case "highSale": case "lowSale": return last?.price ? BigInt(last.price) : undefined;
      case "sold": return last && BigInt(last.blockNumber)*10000000n + BigInt(last.logIndex);
      case "offer": return bids.get(id);
      case "rare": case "common": {
        const keys = traits.get(id);
        return keys && [...keys].reduce((sum,key) => sum + traits.size / counts.get(key)!,0);
      }
      case "created": case "oldest": return history[id]?.created;
      case "transfer": return Math.max(history[id]?.transfer ?? 0,last?.blockNumber ?? 0) || undefined;
      default: return listing.createdBlock;
    }
  }
  const scores = new Map(items.map(item => [item,score(item)]));
  const direction = ["price","lowSale","common","oldest"].includes(mode) ? 1 : -1;
  return {
    missing: items.filter(item=>scores.get(item) === undefined).length,
    compare(a:Item,b:Item) {
      const x=scores.get(a), y=scores.get(b);
      if (x === y) return b.listing.createdBlock-a.listing.createdBlock;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      return x < y ? -direction : direction;
    },
  };
}

type Transfer = { block_number:number; from?:{hash:string}; total?:{token_id:string}; token_id?:string };
export async function collectionHistory(api:string, contract:string, signal:AbortSignal) {
  const history:History = {};
  if (!/^0x[0-9a-f]{40}$/i.test(contract)) return history;
  const url = new URL(api + "/tokens/" + contract + "/transfers");
  for(let page=0;page<5;page++) {
    const res = await fetch(url,{signal});
    if (!res.ok) break;
    const data = await res.json() as {items:Transfer[]; next_page_params?:Record<string,string>};
    for (const event of data.items) {
      const id = event.total?.token_id ?? event.token_id;
      if (id == null || !/^\d+$/.test(id) || !Number.isSafeInteger(event.block_number)) continue;
      const entry = history[id] ??= {};
      if (/^0x0{40}$/i.test(event.from?.hash ?? "")) entry.created = Math.min(entry.created ?? Infinity,event.block_number);
      else entry.transfer = Math.max(entry.transfer ?? 0,event.block_number);
    }
    if (!data.next_page_params) break;
    url.search = new URLSearchParams(data.next_page_params).toString();
  }
  return history;
}
