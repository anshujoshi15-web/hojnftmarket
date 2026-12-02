"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

const key = "aura:saved-market-searches";
const event = "aura:saved-market-searches-changed";
type Saved = { href: string; label: string };
function subscribe(update: () => void) {
  window.addEventListener(event, update);
  window.addEventListener("storage", update);
  return () => { window.removeEventListener(event, update); window.removeEventListener("storage", update); };
}
function read() {
  try { return localStorage.getItem(key) ?? "[]"; } catch { return "[]"; }
}
function parse(raw: string): Saved[] {
  try {
    const items = JSON.parse(raw);
    return Array.isArray(items) ? items.filter(item => typeof item?.href === "string" && item.href.startsWith("/market?") && typeof item.label === "string") : [];
  } catch { return []; }
}
function write(items: Saved[]) {
  localStorage.setItem(key, JSON.stringify(items));
  window.dispatchEvent(new Event(event));
}
export function saveMarketSearch(item: Saved) {
  write([item, ...parse(read()).filter(old => old.href !== item.href)].slice(0, 20));
}
export function SavedMarketSearches() {
  const items = parse(useSyncExternalStore(subscribe, read, () => "[]"));
  return <section className="aura-feature-panel"><h2>Saved searches</h2>
    {items.length ? <ul>{items.map(item => <li key={item.href}><Link href={item.href}>{item.label}</Link>{" "}<button onClick={() => write(parse(read()).filter(old => old.href !== item.href))}>Remove</button></li>)}</ul> : <p>Save your filters from Market to reuse them here.</p>}
  </section>;
}
