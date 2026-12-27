import { siteOrigin } from "@/lib/aura-discovery";
import { env } from "@runtime-env";
import { isAddress, isHex, verifyMessage } from "viem";
import { maxProfileBytes, profileMessage, type Pictures } from "@/lib/profile-images";
import type { D1Database } from "@/lib/marketplace-index";

export const dynamic = "force-dynamic";

async function database() {
  const db = (env as unknown as { DB?: D1Database }).DB;
  if (!db) throw new Error("Missing persistent database");
  await db.batch([db.prepare(`CREATE TABLE IF NOT EXISTS profile_images (
    wallet TEXT PRIMARY KEY, revision INTEGER NOT NULL, images TEXT NOT NULL)`)]);
  return db;
}
function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
const unavailable = () => reply({ error: "Profile sync is unavailable. Try again later." }, 503);

export async function GET(request: Request) {
  const wallet = new URL(request.url).searchParams.get("wallet")?.toLowerCase();
  if (!wallet || !isAddress(wallet)) return reply({error:"Invalid wallet"}, 400);
  try {
    const db = await database();
    const row = await db.prepare("SELECT revision, images FROM profile_images WHERE wallet=?")
      .bind(wallet).first<{ revision: number; images: string }>();
    return reply(row ? { revision: row.revision, images: JSON.parse(row.images) } : { revision: 0, images: {} });
  } catch { return unavailable(); }
}

function validImage(value: unknown) {
  if (value === undefined) return true;
  if (typeof value !== "string" || !/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  const bytes = atob(value.slice(23));
  return bytes.startsWith("RIFF") && bytes.slice(8,16).startsWith("WEBPVP8");
}

export async function POST(request: Request) {
  // HTTPS may terminate at the proxy. Verify the exact origin the wallet signed.
  const origin = request.headers.get("origin");
  if (!origin || origin === "null" || (origin !== siteOrigin && origin !== new URL(request.url).origin)) {
    return reply({error:"Invalid origin"},403);
  }
  const reader = request.body?.getReader();
  if (!reader) return reply({error:"Missing body"},400);
  let images: Pictures, wallet: string, revision: number;
  try {
    const decoder = new TextDecoder();
    let raw = "", size = 0;
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxProfileBytes + 4096) {
        await reader.cancel();
        return reply({error:"Images too large"},413);
      }
      raw += decoder.decode(value, {stream:true});
    }
    const data = JSON.parse(raw + decoder.decode());
    wallet = data.wallet.toLowerCase();
    revision = data.revision;
    const { expires, signature } = data;
    images = {avatar:data.images.avatar, cover:data.images.cover};
    if (!isAddress(wallet) || !Number.isSafeInteger(revision) || revision < 0 ||
        !Number.isSafeInteger(expires) || expires <= Date.now() || expires > Date.now()+360000 ||
        !isHex(signature) || !validImage(images.avatar) || !validImage(images.cover) ||
        JSON.stringify(images).length > maxProfileBytes) return reply({error:"Invalid or expired update"},400);
    const message = profileMessage(origin, wallet, revision, expires, images);
    if (!await verifyMessage({address:wallet,message,signature})) return reply({error:"Wallet signature mismatch"},403);
  } catch { return reply({error:"Invalid profile update"},400); }
  try {
    const db = await database();
    // Keep a revision even after reset so old signatures cannot restore deleted images.
    const statement = revision === 0
      ? db.prepare("INSERT INTO profile_images(wallet,revision,images) VALUES(?,1,?) ON CONFLICT(wallet) DO NOTHING RETURNING revision").bind(wallet,JSON.stringify(images))
      : db.prepare("UPDATE profile_images SET images=?, revision=revision+1 WHERE wallet=? AND revision=? RETURNING revision").bind(JSON.stringify(images),wallet,revision);
    const [result] = await db.batch([statement]);
    if (!result.results.length) return reply({error:"Another device updated this profile. Close the editor and reopen it."},409);
    return reply({revision:revision+1});
  } catch { return unavailable(); }
}
