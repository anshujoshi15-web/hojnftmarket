"use client";

import { Copy, Wallet } from "lucide-react";
import { useState } from "react";
import type { Address } from "viem";
import { normalize } from "viem/ens";
import { useEnsAvatar, useEnsName } from "wagmi";

const ensQuery = { staleTime: 5 * 60_000, retry: false };

function normalizeName(name: string | null | undefined) {
  try {
    return name ? normalize(name) : undefined;
  } catch {
    return undefined;
  }
}

export function ProfileWalletIdentity({ address, customAvatar }: { address: Address; customAvatar?: string }) {
  const { data: ensName } = useEnsName({ address, chainId: 1, query: ensQuery });
  const name = normalizeName(ensName);
  const { data: avatar } = useEnsAvatar({
    name,
    chainId: 1,
    query: { ...ensQuery, enabled: Boolean(name) },
  });
  const [failedAvatar, setFailedAvatar] = useState<string>();
  const [copyStatus, setCopyStatus] = useState("");
  const avatarUrl = customAvatar ?? (avatar?.startsWith("https://") ? avatar : undefined);

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setCopyStatus("Wallet address copied.");
    } catch {
      setCopyStatus("Couldn't copy automatically. Select the address to copy it.");
    }
  }

  return <>
    <div className="aura-profile-avatar">
      {avatarUrl && avatarUrl !== failedAvatar
        ? <img className="aura-profile-ens-avatar" src={avatarUrl} alt={`${name ?? address} profile picture`}
            referrerPolicy="no-referrer" onError={() => setFailedAvatar(avatarUrl)} />
        : <span aria-hidden="true">{address.slice(2, 4).toUpperCase()}</span>}
    </div>
    <div className="aura-profile-identity">
      <span className="aura-profile-eyebrow">YOUR PROFILE</span>
      <h1>{name ?? "My collection"}</h1>
      <div className="aura-profile-wallet">
        <Wallet size={16} aria-hidden="true"/>
        <code>{address}</code>
        <button type="button" className="aura-profile-address" onClick={() => void copyAddress()}
          aria-label="Copy wallet address" title="Copy wallet address"><Copy size={16} aria-hidden="true"/></button>
      </div>
      <span role="status" className="aura-copy-status">{copyStatus}</span>
    </div>
  </>;
}
