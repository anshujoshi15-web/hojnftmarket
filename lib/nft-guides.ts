export type NftGuide = {
  slug: string;
  title: string;
  description: string;
  sections: [string, string][];
  action: [string, string];
};

export const nftGuides: NftGuide[] = [
  {
    slug: "what-is-an-nft",
    title: "What Is an NFT? A Beginner’s Guide",
    description: "Learn what an NFT is, what owning one means, and how to identify the right NFT before buying.",
    sections: [
      ["What does NFT stand for?", "NFT stands for non-fungible token. It is a blockchain record that identifies a specific item or edition. A token can represent digital art, a game item, a membership, or another asset."],
      ["What do you own when you buy one?", "You control the token in your wallet. Copyright, commercial rights, and access to associated services depend on the creator’s terms. The artwork itself may be stored separately and linked through the token’s metadata."],
      ["How can you identify an NFT?", "Check the blockchain network, collection contract address, and token ID together. Names and images can be copied, so compare the contract address with the one published by the creator."],
    ],
    action: ["/market", "Browse NFTs on AURA"],
  },
  {
    slug: "how-to-create-an-nft",
    title: "How to Create an NFT Step by Step",
    description: "Prepare artwork, choose a blockchain and NFT standard, mint your first NFT, and list it for sale.",
    sections: [
      ["1. Prepare your artwork and rights", "Use a file you created or have permission to mint. Prepare a title, description, and any traits you want collectors to see. Decide which usage rights buyers receive and publish those terms separately."],
      ["2. Choose a blockchain and collection type", "Compare where your audience collects, the network’s gas currency, and marketplace support. ERC-721 suits individually identified pieces. ERC-1155 can represent multiple copies under one token ID."],
      ["3. Mint and verify the NFT", "Connect your wallet to a minting tool, configure the collection, upload the artwork and metadata, and review the transaction and gas fee. After confirmation, verify the contract address, token ID, and artwork link in a block explorer."],
      ["4. List the NFT for sale", "Minting creates the NFT. Listing sets the sale terms. Open the NFT in your AURA profile on its network, review the price and any required approval, then confirm the listing in your wallet."],
    ],
    action: ["/create", "Explore the NFT launchpad"],
  },
  {
    slug: "erc-20-vs-erc-721-vs-erc-1155",
    title: "ERC-20 vs ERC-721 vs ERC-1155 Explained",
    description: "Compare Ethereum token standards and learn which contract type to choose for unique NFTs and editions.",
    sections: [
      ["ERC-20 for interchangeable balances", "ERC-20 tracks balances of interchangeable units. Stablecoins often use it. A purchase can use a currency while the artwork being purchased follows a separate NFT standard."],
      ["ERC-721 for individually identified NFTs", "Each token ID has a single owner at a time. This fits unique pieces and collections whose items need separate identities. A collection can contain many different token IDs."],
      ["ERC-1155 for editions and more", "One contract can manage many token IDs, with each ID carrying its own balances and supply. For a ten-copy art edition, collectors can hold different quantities of the same token ID."],
      ["Collection contracts and marketplace contracts", "The collection contract tracks ownership and transfers. A separate marketplace contract handles listings and sales. Check both addresses when reviewing an approval or purchase. ERC-2981 can report royalty information, with payment handled by the marketplace."],
    ],
    action: ["/collections", "Explore NFT collections"],
  },
  {
    slug: "how-to-buy-an-nft",
    title: "How to Buy an NFT on AURA",
    description: "Find a listed NFT, check its collection and network, review the price and gas, and confirm the purchase.",
    sections: [
      ["Find a listing", "Open Market and choose a network, or search for an artwork, collection, or token ID. Open the NFT and compare the contract address with the creator’s official collection."],
      ["Review the purchase", "Connect your wallet and check that it has funds on the listing’s network. Review the price, quantity for editions, and network fee. For several purchases, review each cart group separately by network."],
      ["Confirm and check your wallet", "AURA checks eligible purchases before signing. If a price or seller changes, refresh the listing and review the updated terms. After confirmation, open Profile on the same network or check the transaction in its explorer."],
    ],
    action: ["/market", "Find listed NFTs"],
  },
  {
    slug: "how-to-sell-an-nft",
    title: "How to Sell an NFT on AURA",
    description: "Learn how to list ERC-721 NFTs and ERC-1155 editions, manage a listing, and withdraw sale proceeds.",
    sections: [
      ["Find the NFT you own", "Connect the wallet that owns the NFT and choose its network in Profile. Open the item and choose List for sale. For ERC-1155 editions, check the quantity and price per copy."],
      ["Review approval, price, and proceeds", "A collection approval can grant the marketplace permission to transfer NFTs from that collection, so verify the operator address before signing. Review the listing price, marketplace fee, applicable royalties, and wallet gas. Batch listing depends on the deployed contract."],
      ["Manage the listing after publishing", "Return to Listings in Profile to find your item. Open it to change the price or cancel. If your sale leaves a withdrawable balance, use Wallet & proceeds and choose the correct network."],
    ],
    action: ["/profile", "Open your profile"],
  },
  {
    slug: "nft-gas-fees-royalties-and-approvals",
    title: "NFT Gas Fees, Royalties, and Wallet Approvals",
    description: "Understand the difference between network gas, marketplace fees, creator royalties, and NFT transfer approvals.",
    sections: [
      ["Network gas", "Gas pays the blockchain to process a transaction. Approving a collection, listing, buying, cancelling, or withdrawing can require separate transactions. The wallet shows the fee estimate before each signature."],
      ["Marketplace fee and creator royalty", "A marketplace fee goes to the marketplace and a royalty goes to an eligible creator recipient. Review the seller’s proceeds and the buyer’s total separately, since each can be affected differently."],
      ["Approvals and wallet safety", "Read the network, contract address, and requested permissions in your wallet. A collection-wide approval covers NFTs you own in that collection. Revoking approval can make existing listings unbuyable. Keep your seed phrase private."],
    ],
    action: ["/protocol", "See how AURA trading works"],
  },
];

export const guideCover = ({ slug }: NftGuide) => `/learn/covers/${slug}.webp`;
