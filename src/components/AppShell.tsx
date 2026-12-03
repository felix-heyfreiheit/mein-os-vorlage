"use client";

import { useEffect } from "react";

// Läuft auf jeder Seite: meldet den Service Worker an (Push, offline) und zeigt die Zahl
// offener Entscheidungen am App-Symbol (Dock am Mac, Home-Bildschirm am iPhone).
export function AppShell({ decisions }: { decisions: number }) {
  useEffect(() => {
    // In der Entwicklung nicht: dort wechseln die Programmdateien ständig unter gleichem Namen
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  useEffect(() => {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    try {
      if (decisions > 0) void nav.setAppBadge?.(decisions).catch(() => {});
      else void nav.clearAppBadge?.().catch(() => {});
    } catch {}
  }, [decisions]);

  return null;
}
