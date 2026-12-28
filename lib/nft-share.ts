import { env } from "@runtime-env";
import type { D1Database } from "./marketplace-index";

export type Share = { slug:string; chainId:number; contract:string; tokenId:string; legacy:number; title:string };
export const origin = "https://aura.thehouseofjoshi.com";

export async function shareDb() {
  const db=(env as unknown as {DB:D1Database}).DB;
  await db.batch([db.prepare(`CREATE TABLE IF NOT EXISTS nft_links (
    slug TEXT PRIMARY KEY, chainId INTEGER NOT NULL, contract TEXT NOT NULL,
    tokenId TEXT NOT NULL, legacy INTEGER NOT NULL, title TEXT NOT NULL,
    UNIQUE(chainId,contract,tokenId,legacy))`)]);
  return db;
}

export async function findShare(slug:string) {
  if(!/^[a-z0-9-]{1,60}$/.test(slug)) return null;
  return (await shareDb()).prepare("SELECT * FROM nft_links WHERE slug=?").bind(slug).first<Share>();
}
