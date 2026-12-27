import { keccak256, toBytes } from "viem";

export type Pictures = { cover?: string; avatar?: string };
export const maxProfileBytes = 900_000;
export function profileMessage(origin: string, wallet: string, revision: number, expires: number, images: Pictures) {
  const hash = keccak256(toBytes(JSON.stringify([images.avatar ?? "", images.cover ?? ""])));
  return [
    "AURA public profile update", origin, "Wallet: " + wallet.toLowerCase(),
    "Publish my profile picture and cover choices. This does not authorize a transaction.",
    "Image digest: " + hash, "Current revision: " + revision, "Expires: " + new Date(expires).toISOString(),
  ].join("\n");
}
