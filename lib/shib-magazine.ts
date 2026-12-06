export const shibMagazine = {
  chainId: 109,
  contract: "0x007bbf85988caf18cf4222c9214e4fa019b3e002",
  name: "Shib Magazine Covers",
} as const;

export function isShibMagazine(chainId: number, contract: string) {
  return chainId === shibMagazine.chainId && contract.toLowerCase() === shibMagazine.contract;
}
