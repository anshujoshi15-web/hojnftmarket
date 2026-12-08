"use client";

import { useEffect, useRef } from "react";

type Bookmark = { href: string; x: number; y: number };
type Journey = { from: string; to: string; at: number };
const pendingKey = "aura:browse-journey";
let pending: Journey | undefined;


function currentHref() {
  return location.pathname + location.search + location.hash;
}

function arrivingJourney() {
  if (pending?.to === currentHref()) return pending;
  try {
    const saved = JSON.parse(sessionStorage.getItem(pendingKey) ?? "null") as Journey | null;
    if (saved?.to === currentHref() && Date.now() - saved.at < 30_000
      && document.referrer === new URL(saved.from, location.origin).href.split("#")[0]) return saved;
  } catch { /* Navigation is still available without session storage. */ }
}

export function browseOrigin() {
  const journey = arrivingJourney() ?? history.state?.auraBrowseJourney as Journey | undefined;
  return journey?.to === currentHref() ? journey.from : undefined;
}

export function useBrowseHistory(pathname: string) {
  useEffect(() => {
    const journey = arrivingJourney();
    if (journey) {
      history.replaceState({ ...history.state, auraBrowseJourney: journey }, "");
      pending = undefined;
      try { sessionStorage.removeItem(pendingKey); } catch {}
    }
  }, [pathname]);

  useEffect(() => {
    let stopRestoring = () => {};

    function rememberClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!anchor || anchor.hasAttribute("download") || anchor.hasAttribute("data-aura-back") || (anchor.target && anchor.target !== "_self")) return;
      const next = new URL(anchor.href, location.href);
      if (next.origin !== location.origin || next.pathname === location.pathname) return;
      stopRestoring();
      const href = currentHref();
      const bookmark = { href, x: scrollX, y: scrollY };
      window.dispatchEvent(new Event("aura:browse-leave"));
      history.replaceState({ ...history.state, auraBrowseBookmark: bookmark }, "");
      pending = { from: href, to: next.pathname + next.search + next.hash, at: Date.now() };
      try { sessionStorage.setItem(pendingKey, JSON.stringify(pending)); } catch {}
    }

    function restore(event: PopStateEvent) {
      pending = undefined;
      try { sessionStorage.removeItem(pendingKey); } catch {}
      stopRestoring();
      const bookmark = event.state?.auraBrowseBookmark as Bookmark | undefined;
      if (!bookmark || bookmark.href !== currentHref()) return;

      let frame = 0;
      const started = performance.now();
      stopRestoring = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener("wheel", stopRestoring);
        window.removeEventListener("touchstart", stopRestoring);
        window.removeEventListener("keydown", stopRestoring);
      };
      function attempt() {
        if (currentHref() !== bookmark?.href || performance.now() - started > 5000) {
          stopRestoring();
          return;
        }
        scrollTo({ left: bookmark.x, top: bookmark.y, behavior: "instant" });
        if (Math.abs(scrollY - bookmark.y) > 2 || performance.now() - started < 450) {
          frame = requestAnimationFrame(attempt);
        } else {
          stopRestoring();
        }
      }
      window.addEventListener("wheel", stopRestoring, { passive: true });
      window.addEventListener("touchstart", stopRestoring, { passive: true });
      window.addEventListener("keydown", stopRestoring);
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(attempt); });
    }

    document.addEventListener("click", rememberClick, true);
    window.addEventListener("popstate", restore);
    return () => {
      stopRestoring();
      document.removeEventListener("click", rememberClick, true);
      window.removeEventListener("popstate", restore);
    };
  }, []);
}

export function useBrowseSnapshot<T>(key: string, snapshot: T, apply: (value: T) => void) {
  const current = useRef({ snapshot, apply });
  useEffect(() => { current.current = { snapshot, apply }; }, [snapshot, apply]);
  useEffect(() => {
    const saved = history.state?.auraBrowseView;
    if (saved?.key === key && saved.href === currentHref()) queueMicrotask(() => current.current.apply(saved.value as T));

    function save() {
      history.replaceState({ ...history.state, auraBrowseView: { key, href: currentHref(), value: current.current.snapshot } }, "");
    }
    window.addEventListener("aura:browse-leave", save);
    return () => window.removeEventListener("aura:browse-leave", save);
  }, [key]);
}
