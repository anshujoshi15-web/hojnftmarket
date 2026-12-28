"use client";

import { deadline, ExpiryField } from "@/app/components/listing-expiry";
import { checkPolygonWeth } from "@/lib/check-polygon-weth";
import { prepareWethBatch } from "@/lib/polygon-weth-batch";
import { announceMarketplaceUpdate } from "@/lib/marketplace-refresh";
import { loadListingMarketplace } from "@/lib/prepare-listing";

import { useCallback, useEffect, useMemo, useState } from "react";
import { zeroAddress, erc721Abi, formatEther, isAddress, type Address } from "viem";
import { useAccount, useConfig, usePublicClient } from "wagmi";
import {
  marketplaceAbi,
  polygonWeth,
  parseNativeAmount,
} from "@/lib/marketplace-abi";
import { readErc721Owner } from "@/lib/prepare-listing";
import {
  marketplaceChains,
  transactionUrl,
  type MarketplaceChainId,
} from "@/lib/marketplace-chains";
import {
  useMarketplaceTransaction,
  TransactionStatus,
} from "./use-marketplace-transaction";

type Item = {
  contractAddress: string;
  tokenId: string;
  name: string | null;
  imageUrl: string | null;
};
type Props = {
  chainId: MarketplaceChainId;
  collection: string;
  items: Item[];
  onRemove: (tokenId: string) => void;
  onClear: () => void;
};
const oldMarkets: Partial<Record<MarketplaceChainId, Address>> = {
  25: "0x74cE4e02E754DAdc3BA27CB4f8678538F0833eab",
  109: "0x455DaD76334a67660D61bb319d8CfF1010e33049",
  5042: "0xD9883fDdf57Ca58f775Bdab96C0e7c3F1c918af3",
  8453: "0x50489Fdc2352917595359667b34b384b33184b91",
};

export function ProfileListingFlow({
  chainId,
  collection: rawCollection,
  items,
  onRemove,
  onClear,
}: Props) {
  const collection = rawCollection.trim().toLowerCase();
  const chain = marketplaceChains[chainId];
  const { address } = useAccount();
  const config = useConfig();
  const client = usePublicClient({ chainId });
  const transaction = useMarketplaceTransaction(chainId);
  const [expiry,setExpiry]=useState("");
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"prices" | "review" | "done">("prices");
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [allPrice, setAllPrice] = useState("");
  const [error, setError] = useState("");
  const [approvalNeeded, setApprovalNeeded] = useState<boolean | null>(null);
  const [receipts, setReceipts] = useState<string[]>([]);
  const [weth, setWeth] = useState(false);
  const currency = weth ? "WETH" : chain.currency;
  const [wethAllowed, setWethAllowed] = useState<boolean | null | "error">(
    null,
  );
  const [checkAttempt, retryCheck] = useState(0);
  const readWeth = useCallback(
    async (market: Address) => {
      if (!client) throw new Error("Polygon client unavailable");
      return client.readContract({
        address: market,
        abi: marketplaceAbi,
        functionName: "allowedPaymentTokens",
        args: [polygonWeth],
      });
    },
    [client],
  );
  useEffect(() => {
    if (!open || chainId !== 137) return;
    let active = true;
    setWethAllowed(null);
    void checkPolygonWeth(readWeth)
      .then((allowed) => {
        if (active) setWethAllowed(allowed);
      })
      .catch(() => {
        if (active) setWethAllowed("error");
      });
    return () => {
      active = false;
    };
  }, [open, chainId, readWeth, checkAttempt]);
  const [floorPrice, setFloorPrice] = useState<bigint | null>(null);
  const [completeFloor, setCompleteFloor] = useState(false);
  const total = useMemo(() => {
    try {
      return items.reduce(
        (sum, item) => sum + parseNativeAmount(prices[item.tokenId] ?? ""),
        0n,
      );
    } catch {
      return null;
    }
  }, [items, prices]);
  const belowFloor = items.filter((item) => {
    if (weth || floorPrice === null || floorPrice <= 0n) return false;
    try {
      return parseNativeAmount(prices[item.tokenId] ?? "") < floorPrice;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetch(`/api/indexer?chainId=${chainId}`)
      .then((response) =>
        response.ok
          ? (response.json() as Promise<{
              collections?: Array<{ nftAddress: string; floorPrice: string }>;
              listings?: Array<{ nftAddress: string; price: string }>;
              sync?: { caughtUp: boolean } | null;
              syncError?: string | null;
            }>)
          : null,
      )
      .then((data) => {
        if (!active) return;
        const prices = [
          ...(data?.collections ?? [])
            .filter(
              (item) =>
                item.nftAddress.toLowerCase() === collection.toLowerCase(),
            )
            .map((item) => BigInt(item.floorPrice)),
          ...(data?.listings ?? [])
            .filter(
              (item) =>
                item.nftAddress.toLowerCase() === collection.toLowerCase(),
            )
            .map((item) => BigInt(item.price)),
        ].filter((price) => price > 0n);
        setFloorPrice(
          prices.length
            ? prices.reduce((lowest, price) =>
                price < lowest ? price : lowest,
              )
            : null,
        );
        setCompleteFloor(Boolean(data?.sync?.caughtUp && !data?.syncError));
      })
      .catch(() => {
        if (active) {
          setFloorPrice(null);
          setCompleteFloor(false);
        }
      });
    return () => {
      active = false;
    };
  }, [open, chainId, collection]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !transaction.pending) {
        setOpen(false);
        if (step === "done") onClear();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, transaction.pending, step, onClear]);
  if (!items.length) return null;
  function review() {
    if ((chainId === 1 || chainId === 33139) && items.length > 1) {
      setError(
        "Ethereum and ApeChain currently support listing one NFT at a time. Select one NFT to continue.",
      );
      return;
    }
    if (!total || total <= 0n) {
      setError(
        "Enter a positive price for every selected NFT, up to 18 decimal places.",
      );
      return;
    }
    setError("");
    setStep("review");
    if (client && address)
      void loadListingMarketplace(chainId)
        .then((market) =>
          client.readContract({
            address: collection as Address,
            abi: erc721Abi,
            functionName: "isApprovedForAll",
            args: [address, market],
          }),
        )
        .then((value) => setApprovalNeeded(!value))
        .catch(() => setApprovalNeeded(null));
  }
  async function submit() {
    if (!address) {
      setError("Reconnect the wallet that owns these NFTs before listing.");
      return;
    }
    if (!client) {
      setError(
        `Could not connect to ${chain.name}. Reload the page and try again.`,
      );
      return;
    }
    if (!isAddress(collection)) {
      setError(
        "Invalid collection address. Refresh your holdings and select the NFTs again.",
      );
      return;
    }
    if (!total) {
      setStep("prices");
      setError(
        "Enter a positive price for every selected NFT, up to 18 decimal places.",
      );
      return;
    }
    const tokenIds = items.map((item) => BigInt(item.tokenId));
    const amounts = items.map((item) =>
      parseNativeAmount(prices[item.tokenId]),
    );
    setError("");
    const success = await transaction.run("Listing", async (send) => {
      const market = await loadListingMarketplace(chainId);
      const version = await client.readContract({
        address: market,
        abi: marketplaceAbi,
        functionName: "marketplaceVersion",
      });
      const end=deadline(expiry,version);
      if (
        weth &&
        (chainId !== 137 ||
          version < 6n ||
          !(await checkPolygonWeth(readWeth, market)))
      )
        throw new Error(
          "WETH is unavailable on this marketplace. Return to prices to choose POL.",
        );
      if (!weth && version < 8n && items.length > 1)
        throw new Error(
          "This marketplace supports listing one NFT at a time. Select one NFT to continue.",
        );
      if (
        new Set(items.map((item) => item.tokenId)).size !== items.length ||
        items.some(
          (item) =>
            item.contractAddress.toLowerCase() !== collection.toLowerCase(),
        )
      )
        throw new Error("Select unique NFTs from one collection.");
      const batch =
        weth && tokenIds.length > 1 && version < 9n
          ? await prepareWethBatch(
              config,
              address,
              market,
              collection as Address,
              tokenIds,
              amounts,
            )
          : null;
      if (batch?.hash) {
        setReceipts([batch.hash]);
        announceMarketplaceUpdate(chainId);
        return;
      }
      for (const tokenId of tokenIds) {
        const owner = await readErc721Owner(
          client,
          collection as Address,
          tokenId,
        );
        if (owner.toLowerCase() !== address.toLowerCase())
          throw new Error(
            `You no longer own token #${tokenId}. Refresh Profile.`,
          );
        const current = await client.readContract({
          address: market,
          abi: marketplaceAbi,
          functionName: "getListing",
          args: [collection as Address, tokenId],
        });
        if (
          current.price > 0n &&
          current.seller.toLowerCase() === address.toLowerCase()
        )
          throw new Error(
            `Token #${tokenId} is already listed here. Cancel that listing first.`,
          );
        if (chainId === 137 && version >= 6n) {
          const token = await client.readContract({
            address: market,
            abi: marketplaceAbi,
            functionName: "getTokenListing",
            args: [collection as Address, tokenId],
          });
          if (
            token.price > 0n &&
            token.seller.toLowerCase() === address.toLowerCase()
          )
            throw new Error(
              `Token #${tokenId} already has a token listing. Cancel it first.`,
            );
        }
        const old = oldMarkets[chainId];
        if (old) {
          const previous = await client.readContract({
            address: old,
            abi: marketplaceAbi,
            functionName: "getListing",
            args: [collection as Address, tokenId],
          });
          if (
            previous &&
            previous.price > 0n &&
            previous.seller.toLowerCase() === address.toLowerCase()
          )
            throw new Error(
              `Token #${tokenId} has an open order. Cancel it under Profile → Listings before relisting.`,
            );
        }
      }
      const approved = await client.readContract({
        address: collection as Address,
        abi: erc721Abi,
        functionName: "isApprovedForAll",
        args: [address, market],
      });
      if (!approved) {
        await send(
          {
            address: collection as Address,
            abi: erc721Abi,
            functionName: "setApprovalForAll",
            args: [market, true],
          },
          "One-time collection approval",
        );
        const nowApproved = await client.readContract({
          address: collection as Address,
          abi: erc721Abi,
          functionName: "isApprovedForAll",
          args: [address, market],
        });
        if (!nowApproved)
          throw new Error(
            "Collection approval was not confirmed. Please try again.",
          );
      }
      if (end) {
        const receipt=await send({address:market,abi:marketplaceAbi,functionName:"listTimed",
          args:[collection as Address,tokenIds,weth ? polygonWeth : zeroAddress,amounts,end]}, "List with expiry");
        setReceipts([receipt.transactionHash]);
        return;
      }
      if (weth && tokenIds.length > 1 && version >= 9n) {
        const receipt = await send(
          {
            address: market,
            abi: marketplaceAbi,
            functionName: "batchListTokenItems",
            args: [collection as Address, tokenIds, polygonWeth, amounts],
          },
          "List selected NFTs in WETH",
        );
        setReceipts([receipt.transactionHash]);
        return;
      }
      if (batch?.submit) {
        await Promise.all(
          tokenIds.map((id, i) =>
            client.simulateContract({
              account: address,
              address: market,
              abi: marketplaceAbi,
              functionName: "listTokenItem",
              args: [collection as Address, id, polygonWeth, amounts[i]],
            }),
          ),
        );
        const hash = await batch.submit();
        setReceipts([hash]);
        announceMarketplaceUpdate(chainId);
        return;
      }
      if (weth) {
        const receipt = await send(
          {
            address: market,
            abi: marketplaceAbi,
            functionName: "listTokenItem",
            args: [collection as Address, tokenIds[0], polygonWeth, amounts[0]],
          },
          "List NFT in WETH",
        );
        setReceipts([receipt.transactionHash]);
        return;
      }
      const receipt = await send(
        {
          address: market,
          abi: marketplaceAbi,
          functionName: items.length === 1 ? "listItem" : "batchList",
          args:
            items.length === 1
              ? [collection as Address, tokenIds[0], amounts[0]]
              : [collection as Address, tokenIds, amounts],
        },
        items.length === 1 ? "List NFT" : "List selected NFTs",
      );
      setReceipts((previous) => [...previous, receipt.transactionHash]);
    });
    if (success) setStep("done");
  }
  return (
    <>
      <div
        className="profile-listing-bar"
        role="region"
        aria-label="Selected NFTs for listing"
      >
        <div className="profile-listing-bar-items">
          {items
            .slice(0, 4)
            .map((item) =>
              item.imageUrl ? (
                <img key={item.tokenId} src={item.imageUrl} alt="" />
              ) : (
                <span key={item.tokenId}>#{item.tokenId}</span>
              ),
            )}
          {items.length > 4 && <span>+{items.length - 4}</span>}
        </div>
        <strong>
          {items.length} selected <small>· {chain.name} · one collection</small>
        </strong>
        <button
          type="button"
          className="profile-listing-clear"
          onClick={onClear}
        >
          Clear
        </button>
        <button
          type="button"
          className="profile-listing-primary"
          onClick={() => {
            setOpen(true);
            setReceipts([]);
            setStep("prices");
            setError("");
          }}
        >
          List {items.length} NFT{items.length === 1 ? "" : "s"}
        </button>
      </div>
      {open && (
        <div
          className="profile-listing-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !transaction.pending) {
              setOpen(false);
              if (step === "done") onClear();
            }
          }}
        >
          <section
            className="profile-listing-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-listing-title"
          >
            <header>
              <div>
                <small>
                  {chain.name} · {items.length} NFT
                  {items.length === 1 ? "" : "s"}
                </small>
                <h2 id="profile-listing-title">
                  {step === "prices"
                    ? "Create listings"
                    : step === "review"
                      ? "Review listings"
                      : "Listings submitted"}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close listing dialog"
                disabled={transaction.pending}
                onClick={() => {
                  setOpen(false);
                  if (step === "done") onClear();
                }}
              >
                ×
              </button>
            </header>
            {step === "prices" && (
              <>
                <p>
                  Set one price for the selection or edit individual prices.
                </p>
                {chainId === 137 && (
                  <>
                    <div
                      className="listing-currency"
                      role="group"
                      aria-label="Listing currency"
                    >
                      <strong>Listing currency</strong>
                      {(["POL", "WETH"] as const).map((symbol) => (
                        <button
                          key={symbol}
                          type="button"
                          aria-pressed={currency === symbol}
                          disabled={symbol === "WETH" && wethAllowed !== true}
                          onClick={() => {
                            if (symbol === currency) return;
                            setWeth(symbol === "WETH");
                            setAllPrice("");
                            setPrices({});
                            setError("");
                          }}
                        >
                          {symbol}
                        </button>
                      ))}
                    </div>
                    <p role="status">
                      {wethAllowed === null
                        ? "Checking WETH availability…"
                        : wethAllowed === "error"
                          ? "Couldn’t verify Polygon WETH. "
                          : !wethAllowed
                            ? "This marketplace has disabled WETH. "
                            : weth
                              ? "One listing transaction per collection. Gas is paid in POL."
                              : "Changing currency clears all prices."}
                      {(wethAllowed === "error" || wethAllowed === false) && (
                        <button
                          type="button"
                          onClick={() => retryCheck((n) => n + 1)}
                        >
                          Retry check
                        </button>
                      )}
                    </p>
                  </>
                )}
                {!weth && floorPrice !== null && (
                  <p>
                    {completeFloor
                      ? "Current marketplace floor"
                      : "Observed listing low"}
                    : {formatEther(floorPrice)} {currency}
                  </p>
                )}
                <div className="profile-listing-set-all">
                  <label htmlFor="profile-listing-all">Set all prices</label>
                  <div>
                    <input
                      id="profile-listing-all"
                      inputMode="decimal"
                      value={allPrice}
                      onChange={(event) => setAllPrice(event.target.value)}
                      placeholder="0.00"
                    />
                    <span>{currency}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setPrices(
                          Object.fromEntries(
                            items.map((item) => [item.tokenId, allPrice]),
                          ),
                        )
                      }
                    >
                      Apply
                    </button>
                  </div>
                </div>
                <div className="profile-listing-rows">
                  {items.map((item) => (
                    <div
                      className={`profile-listing-row${belowFloor.some((below) => below.tokenId === item.tokenId) ? " listing-below-floor-row" : ""}`}
                      key={item.tokenId}
                    >
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt="" />
                      ) : (
                        <span className="profile-listing-fallback">
                          #{item.tokenId}
                        </span>
                      )}
                      <div className="profile-listing-item-name">
                        <strong>{item.name || `Token #${item.tokenId}`}</strong>
                        <small>#{item.tokenId}</small>
                      </div>
                      <label>
                        <span>Price</span>
                        <input
                          aria-label={`Price for ${item.name || `token #${item.tokenId}`}`}
                          inputMode="decimal"
                          placeholder="0.00"
                          value={prices[item.tokenId] ?? ""}
                          onChange={(event) =>
                            setPrices((current) => ({
                              ...current,
                              [item.tokenId]: event.target.value,
                            }))
                          }
                        />
                        <em>{currency}</em>
                      </label>
                      <button
                        type="button"
                        aria-label={`Remove ${item.name || `token #${item.tokenId}`}`}
                        onClick={() => onRemove(item.tokenId)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
                {belowFloor.length > 0 && (
                  <p className="listing-below-floor-alert" role="alert">
                    {belowFloor.length} NFT
                    {belowFloor.length === 1 ? " is" : "s are"} priced below the{" "}
                    {completeFloor
                      ? "current marketplace floor"
                      : "lowest listing currently observed"}{" "}
                    of {formatEther(floorPrice!)} {currency}. Review the price
                    before listing.
                  </p>
                )}
                <ExpiryField value={expiry} change={setExpiry} chainId={chainId}/>
                <div className="profile-listing-summary">
                  <span>Total listing price</span>
                  <strong>
                    {total ? formatEther(total) : "—"} {currency}
                  </strong>
                </div>
                <footer>
                  <button
                    type="button"
                    className="profile-listing-primary"
                    onClick={review}
                    disabled={!total || (weth && wethAllowed !== true)}
                  >
                    Review listings
                  </button>
                </footer>
              </>
            )}
            {step === "prices" && error && <p role="alert">{error}</p>}
            {step === "review" && (
              <>
                <p>Expiry · {expiry ? new Date(expiry).toLocaleString() : "Until sold or cancelled"}</p>
                <div className="profile-listing-rows">
                  {items.map((item) => (
                    <div
                      className={`profile-listing-row profile-listing-review-row${belowFloor.some((below) => below.tokenId === item.tokenId) ? " listing-below-floor-row" : ""}`}
                      key={item.tokenId}
                    >
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt="" />
                      ) : (
                        <span className="profile-listing-fallback">
                          #{item.tokenId}
                        </span>
                      )}
                      <div className="profile-listing-item-name">
                        <strong>{item.name || `Token #${item.tokenId}`}</strong>
                        <small>#{item.tokenId}</small>
                      </div>
                      <strong>
                        {prices[item.tokenId]} {currency}
                      </strong>
                      <button
                        type="button"
                        className="profile-listing-remove"
                        aria-label={`Remove ${item.name || `token #${item.tokenId}`} from this batch`}
                        disabled={transaction.pending}
                        onClick={() => {
                          setError("");
                          onRemove(item.tokenId);
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                {belowFloor.length > 0 && (
                  <p className="listing-below-floor-alert" role="alert">
                    {belowFloor.length} NFT
                    {belowFloor.length === 1 ? " is" : "s are"} below the{" "}
                    {completeFloor
                      ? "current marketplace floor"
                      : "lowest listing currently observed"}{" "}
                    of {formatEther(floorPrice!)} {currency}. Confirm that you
                    want these prices.
                  </p>
                )}
                <div className="profile-listing-summary">
                  <span>Total listing price</span>
                  <strong>
                    {formatEther(total ?? 0n)} {currency}
                  </strong>
                  <span>Marketplace fee on sale (2%)</span>
                  <strong>
                    {formatEther(((total ?? 0n) * 2n) / 100n)} {currency}
                  </strong>
                  <span>Estimated proceeds before creator royalties</span>
                  <strong>
                    {formatEther(((total ?? 0n) * 98n) / 100n)} {currency}
                  </strong>
                </div>
                <p className="profile-listing-explain">
                  Your NFTs stay in your wallet.{" "}
                  {approvalNeeded === false
                    ? "Collection approval is already in place."
                    : "If this collection is not yet approved for this marketplace, your wallet will ask for a separate one-time approval transaction."}{" "}
                  {weth
                    ? "Confirm one WETH listing transaction for the selection. Gas is paid in POL and varies with batch size."
                    : "The selection is listed in one transaction."}{" "}
                  Wallet gas fees are separate.
                </p>
                <TransactionStatus transaction={transaction} />
                {error && (
                  <p className="profile-listing-error" role="alert">
                    {error}
                  </p>
                )}
                <footer>
                  <button
                    type="button"
                    disabled={transaction.pending}
                    onClick={() => setStep("prices")}
                  >
                    Back to prices
                  </button>
                  <button
                    type="button"
                    className="profile-listing-primary"
                    disabled={transaction.pending}
                    onClick={() => void submit()}
                  >
                    {transaction.pending
                      ? "Confirm in wallet…"
                      : "Confirm and list"}
                  </button>
                </footer>
              </>
            )}
            {step === "done" && (
              <>
                <p>
                  Your listings are confirmed. The marketplace may take a moment
                  to show the new listings.
                </p>
                {receipts.map((hash, i) => (
                  <p key={hash}>
                    <a
                      href={transactionUrl(chainId, hash)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View transaction {i + 1} ↗
                    </a>
                  </p>
                ))}
                <footer>
                  <button
                    type="button"
                    className="profile-listing-primary"
                    onClick={() => {
                      setOpen(false);
                      onClear();
                    }}
                  >
                    Done
                  </button>
                </footer>
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
