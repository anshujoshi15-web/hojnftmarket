"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

const themeKey = "aura-theme";
const themeEvent = "aura-theme-change";
const getTheme = () => document.documentElement.dataset.theme === "light" ? "light" : "dark";
const getServerTheme = () => "dark" as const;

function subscribe(callback: () => void) {
  window.addEventListener(themeEvent, callback);
  const syncStorage = (event: StorageEvent) => {
    if (event.key === themeKey) applyTheme(event.newValue === "light" ? "light" : "dark");
  };
  window.addEventListener("storage", syncStorage);
  return () => {
    window.removeEventListener(themeEvent, callback);
    window.removeEventListener("storage", syncStorage);
  };
}

function applyTheme(theme: "light" | "dark") {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#faf6ee" : "#0a0a0a");
  window.dispatchEvent(new Event(themeEvent));
}

export function useAuraTheme() {
  return useSyncExternalStore(subscribe, getTheme, getServerTheme);
}

export function ThemeToggle({ mobile = false }: { mobile?: boolean }) {
  const theme = useAuraTheme();
  const light = theme === "light";
  const label = light ? "Switch to dark mode" : "Switch to light mode";
  return <button type="button" className={`aura-theme-toggle ${mobile ? "aura-theme-toggle-mobile" : "court-topbar-icon aura-theme-toggle-desktop"}`}
    aria-label={label} title={label} onClick={() => {
      const next = light ? "dark" : "light";
      try { localStorage.setItem(themeKey, next); } catch { /* The current tab can still change theme. */ }
      applyTheme(next);
    }}>
    {light ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
    {mobile && <span>{light ? "Dark mode" : "Light mode"}</span>}
  </button>;
}
