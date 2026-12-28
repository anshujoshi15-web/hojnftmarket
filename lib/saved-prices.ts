import type { D1Database, Listing } from "./marketplace-index";

// Deliberately omit order IDs and transaction data. A saved price cannot be
// passed to checkout, a floor calculation or a contract write as a listing.
export type SavedPrice = Pick<Listing,"chainId"|"nftAddress"|"tokenId"|"seller"|"tokenType"|"price"|"currency"|"updatedBlock">;

export function priceKey(row:SavedPrice) {
  return [row.chainId,row.nftAddress.toLowerCase(),row.tokenId,row.seller.toLowerCase(),row.currency??"native"].join(":");
}

export async function rememberPrices(db:D1Database, listings:Listing[]) {
  if(!listings.length)return;
  const statements=listings.map(({chainId,nftAddress,tokenId,seller,tokenType,price,currency,updatedBlock})=>{
    const saved={chainId,nftAddress,tokenId,seller,tokenType,price,currency,updatedBlock};
    return db.prepare(`INSERT INTO aura_saved_prices (chain,asset,block,data) VALUES (?,?,?,?)
      ON CONFLICT(asset) DO UPDATE SET block=excluded.block,data=excluded.data
      WHERE excluded.block>aura_saved_prices.block`).bind(chainId,priceKey(saved),updatedBlock,JSON.stringify(saved));
  });
  for(let i=0;i<statements.length;i+=80)await db.batch(statements.slice(i,i+80));
}

export async function savedPrices(db:D1Database,chainId:number,current:string,active:Listing[]) {
  const [history,snapshots]=await db.batch([
    db.prepare("SELECT data FROM aura_saved_prices WHERE chain=? ORDER BY block DESC").bind(chainId),
    db.prepare("SELECT data FROM marketplace_verified_snapshots WHERE scope LIKE ? AND scope<>?").bind(
      `marketplace:v3:${chainId}:%`,`marketplace:v3:${chainId}:${current.toLowerCase()}`),
  ]);
  const seen=new Set(active.map(priceKey));
  const prices=new Map<string,SavedPrice>();
  function add({chainId,nftAddress,tokenId,seller,tokenType,price,currency,updatedBlock}:SavedPrice) {
    const saved={chainId,nftAddress,tokenId,seller,tokenType,price,currency,updatedBlock};
    const key=priceKey(saved);
    if(!seen.has(key) && (prices.get(key)?.updatedBlock??-1)<updatedBlock)prices.set(key,saved);
  }
  for(const row of history.results)add(JSON.parse(String(row.data)));
  // Also include contracts indexed before the price archive was introduced.
  for(const row of snapshots.results){
    const data=JSON.parse(String(row.data));
    for(const item of [...(data.listings??[]),...(data.tokenListings??[])])add(item);
  }
  return [...prices.values()].sort((a,b)=>b.updatedBlock-a.updatedBlock);
}
