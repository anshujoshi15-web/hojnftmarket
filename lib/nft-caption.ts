type Subject = {
  title: string; collection?: string | null; network: string; token: string;
  listing?: string; edition?: boolean; checking?: boolean;
  traits?: {type: string; value: string}[];
};

function clean(value = "") {
  return value.replace(/https?:\/\/\S+|www\.\S+/gi, "").replace(/@/g, "＠").replace(/\s+/g, " ").trim();
}

export function nftCaption(card: Subject) {
  const name = clean(card.title);
  const collection = clean(card.collection ?? "");
  const token = "#" + card.token.replace(/^#/, "");
  const issue = /^The Shib #\d+\b/i.test(name);
  const generic = !name || /^(?:NFT|Token)?\s*#/i.test(name);
  const subject = generic ? (collection || "NFT") + " " + token :
    collection && !issue && !name.toLowerCase().includes(collection.toLowerCase())
      ? name + " · " + collection : name;
  const feature = card.traits?.find(t=>/^(eyes|hair|background|outfit|headwear|accessory|color|element|style)$/i.test(t.type)
    && clean(t.value) && !/^(none|n\/a|null)$/i.test(t.value));
  const details = feature ? clean(feature.value) : "";
  const line = feature && !issue ? clean(feature.type)+" · "+details : "";
  const price = card.listing && !card.checking
    ? (card.edition ? "From "+card.listing+" per edition" : "Listed for "+card.listing) : "";
  const footer = (issue ? "See the cover on AURA" : "View on AURA")+" · "+card.network;
  const limit = Math.max(20, 125 - Array.from(price + footer).length);
  const chars = Array.from(subject);
  const title = chars.length > limit ? chars.slice(0,limit-1).join("")+"…" : subject;
  const opening = issue ? title : /mergirlz|metaoracles|astrals/i.test(subject) ? "Meet "+title : title;
  return [opening, Array.from(title+line).length<=limit ? line : "", price, footer].filter(Boolean).join("\n");
}
