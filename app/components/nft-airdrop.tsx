"use client";

import { useState } from "react";
import { erc1155Abi, isAddress, parseAbi, zeroAddress, type Address } from "viem";
import { useAccount, usePublicClient, useReadContract } from "wagmi";
import { marketplaceChains, type MarketplaceChainId } from "@/lib/marketplace-chains";
import { TransactionStatus, useMarketplaceTransaction } from "./use-marketplace-transaction";

const uniqueTransferAbi = parseAbi(["function safeTransferFrom(address from, address to, uint256 tokenId)"]);
const editionTransferAbi = parseAbi(["function safeTransferFrom(address from, address to, uint256 id, uint256 value, bytes data)"]);
const maxRecipients = 20;
const maxQuantity = (1n << 256n) - 1n;
type Recipient = { address: Address; quantity: bigint };

function parseRecipients(text: string, edition: boolean, sender: Address): Recipient[] {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length || lines.length > (edition ? maxRecipients : 1)) {
    throw new Error(edition ? `Enter 1–${maxRecipients} recipients.` : "Enter one recipient address.");
  }

  const seen = new Set<string>();
  return lines.map((line, index) => {
    const [address, quantityText, ...extra] = line.split(/\s*,\s*/);
    if (!isAddress(address) || address === zeroAddress || address.toLowerCase() === sender.toLowerCase() || extra.length) {
      throw new Error(`Check the recipient address on line ${index + 1}.`);
    }
    const key = address.toLowerCase();
    if (seen.has(key)) throw new Error(`Recipient on line ${index + 1} is entered twice.`);
    seen.add(key);
    if (edition ? !/^[1-9]\d{0,77}$/.test(quantityText ?? "") : quantityText !== undefined) {
      throw new Error(`Check the quantity on line ${index + 1}.`);
    }
    const quantity = edition ? BigInt(quantityText) : 1n;
    if (quantity > maxQuantity) throw new Error(`Quantity on line ${index + 1} is too large.`);
    return { address, quantity };
  });
}

export function NftAirdrop({chainId, collection, tokenId, edition, owner, onTransferred}: {
  chainId: MarketplaceChainId; collection: Address; tokenId: bigint; edition: boolean; owner: boolean;
  onTransferred: () => void;
}) {
  const { address } = useAccount();
  const client = usePublicClient({ chainId });
  const transaction = useMarketplaceTransaction(chainId, { requireMarketplace: false });
  const { data: balance, refetch: refetchBalance } = useReadContract({
    abi: erc1155Abi, address: collection, chainId, functionName: "balanceOf",
    args: [address ?? zeroAddress, tokenId], query: { enabled: edition && !!address },
  });
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [sent, setSent] = useState(0);
  const [error, setError] = useState("");
  const reviewed = recipients.length > 0;
  const complete = reviewed && sent === recipients.length;

  if (!address || (!open && !reviewed && !(edition ? balance : owner))) return null;
  const sender = address;

  function review() {
    try {
      setRecipients(parseRecipients(input, edition, sender));
      setSent(0);
      setError("");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Check the recipients.");
    }
  }

  function advance() {
    setSent(count => count + 1);
    if (edition) void refetchBalance();
    onTransferred();
  }

  async function sendNext() {
    const recipient = recipients[sent];
    if (!recipient) return;

    const confirmed = await transaction.run("NFT airdrop", async send => {
      if (edition && client) {
        const remaining = recipients.slice(sent).reduce((sum, row) => sum + row.quantity, 0n);
        const owned = await client.readContract({
          address: collection, abi: erc1155Abi, functionName: "balanceOf", args: [sender, tokenId],
        });
        if (owned < remaining) throw new Error("Your wallet does not hold enough editions for the remaining recipients.");
      }
      await send(edition ? {
        address: collection, abi: editionTransferAbi, functionName: "safeTransferFrom",
        args: [sender, recipient.address, tokenId, recipient.quantity, "0x"],
      } : {
        address: collection, abi: uniqueTransferAbi, functionName: "safeTransferFrom",
        args: [sender, recipient.address, tokenId],
      });
    }, advance);
    if (confirmed) advance();
  }

  return <details className="royal-nft-accordion nft-airdrop" open={open}
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Airdrop NFT</summary>
    <div className="royal-nft-accordion-body">
      {!reviewed ? <>
        <p>Send this NFT from your wallet on {marketplaceChains[chainId].name}.
          {edition ? " Enter one address and quantity per line, separated by a comma." : ""}</p>
        <label> {edition ? "Recipients and quantities" : "Recipient address"}
          <textarea rows={edition ? 4 : 1} value={input} onChange={event => setInput(event.target.value)}
            placeholder={edition ? "0x…, 1" : "0x…"} maxLength={edition ? 2800 : 64} spellCheck={false} />
        </label>
        <button type="button" onClick={review}>Review airdrop</button>
      </> : <>
        <p>Each recipient requires a wallet confirmation and network gas. Double-check the addresses and cancel any active listings for the NFTs you plan to send.</p>
        <ol>{recipients.map((recipient, index) => <li key={recipient.address}>
          {recipient.address} · {recipient.quantity.toString()} · {index < sent ? "Sent" : "Pending"}
        </li>)}</ol>
        {!complete && <button type="button" disabled={transaction.pending} onClick={() => void sendNext()}>
          Send to recipient {sent + 1} of {recipients.length}
        </button>}
        {sent === 0 && !transaction.pending && <button type="button" onClick={() => setRecipients([])}>Edit recipients</button>}
      </>}
      {error && <p role="alert">{error}</p>}
      <TransactionStatus transaction={transaction} />
    </div>
  </details>;
}
