import { getAccount, getWalletClient, type Config } from "@wagmi/core";
import { encodeFunctionData, type Address } from "viem";
import { getCapabilities, sendCalls, waitForCallsStatus } from "viem/actions";
import { marketplaceAbi, polygonWeth } from "./marketplace-abi";

// V8 batchList accepts only native prices. Atomic execution by the wallet
// preserves the NFT owner as msg.sender on every listTokenItem call.
export async function prepareWethBatch(
  config: Config,
  account: Address,
  market: Address,
  collection: Address,
  tokenIds: bigint[],
  amounts: bigint[],
) {
  const connectorId = getAccount(config).connector?.uid;
  const wallet = await getWalletClient(config, { chainId: 137, account });
  const calls = tokenIds.map((id, i) => ({
    to: market,
    data: encodeFunctionData({
      abi: marketplaceAbi,
      functionName: "listTokenItem",
      args: [collection, id, polygonWeth, amounts[i]],
    }),
  }));
  const key =
    "aura:weth:137:" + account.toLowerCase() + ":" + market.toLowerCase();
  const selection = JSON.stringify(calls);
  const stored = sessionStorage.getItem(key);
  const pending: { id: string; selection: string } | null = stored
    ? JSON.parse(stored)
    : null;
  async function confirm(id: string) {
    const result = await waitForCallsStatus(wallet, {
      id,
      timeout: 180_000,
    }).catch(() => {
      throw new Error(
        "WETH batch submitted. Retry in this tab to check the pending batch without sending it again.",
      );
    });
    if (result.status === "failure") {
      sessionStorage.removeItem(key);
      throw new Error(
        "The wallet reported a failed WETH batch. Check your wallet before retrying.",
      );
    }
    const receipt = result.receipts?.[0];
    if (
      result.status !== "success" ||
      !result.atomic ||
      result.receipts?.length !== 1 ||
      !receipt?.transactionHash ||
      receipt.status !== "success"
    ) {
      throw new Error(
        "Could not verify a single successful batch transaction. Check your wallet before continuing.",
      );
    }
    sessionStorage.removeItem(key);
    return receipt.transactionHash;
  }
  if (pending) {
    const hash = await confirm(pending.id);
    if (pending.selection !== selection)
      throw new Error(
        "Previous WETH batch confirmed. Refresh your listings before continuing.",
      );
    return { hash };
  }
  const capabilities = await getCapabilities(wallet, {
    account,
    chainId: 137,
  }).catch(() => undefined);
  // Some connectors only return capabilities when asked for all chains.
  const status =
    capabilities?.atomic?.status ??
    (await getCapabilities(wallet, { account }).catch(() => undefined))?.[137]
      ?.atomic?.status;
  if (status !== "ready" && status !== "supported")
    throw new Error(
      "This Polygon marketplace requires wallet support for atomic batching. Select one WETH listing or switch to POL for the batch. No listings were sent.",
    );
  return {
    submit: async () => {
      const current = getAccount(config);
      if (
        current.chainId !== 137 ||
        current.address?.toLowerCase() !== account.toLowerCase() ||
        current.connector?.uid !== connectorId
      )
        throw new Error("Wallet or network changed. Reopen the listing form.");
      const { id } = await sendCalls(wallet, {
        account,
        chain: wallet.chain,
        calls,
        forceAtomic: true,
        experimental_fallback: false,
      });
      sessionStorage.setItem(key, JSON.stringify({ id, selection }));
      return confirm(id);
    },
  };
}
