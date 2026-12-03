"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export type LiveDetail = { tables: string[]; handled: boolean };

// Seiten, die im Hintergrund vorgeladen werden, damit der erste Tipp darauf sofort da ist (Kalender nicht: der fragt Google)
const WARM = ["/", "/tasks", "/journal", "/habits", "/inbox", "/projekte"];

// Echtzeit und Tempo (Karte 99). Der Server steht in Europa, von weit weg dauert jede Anfrage fast eine Sekunde. Deshalb:
// 1. Seiten kommen aus dem Speicher des Routers (staleTimes in next.config.ts) und werden danach still aufgefrischt.
// 2. /api/live meldet jede Änderung in der Datenbank. Ansichten mit eigenem Zustand (Tasks) holen sich ihre Daten selbst
//    und setzen handled, alle anderen Seiten frischt router.refresh() auf.
export function LiveSync() {
  const router = useRouter();
  const pathname = usePathname();
  const navStart = useRef(0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Seitenwechsel merken: kam die neue Seite schneller als jede Serverantwort, stammt sie aus dem Speicher
  useEffect(() => {
    const mark = (e: Event) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (e.type === "popstate" || (a instanceof HTMLAnchorElement && a.origin === location.origin)) navStart.current = performance.now();
    };
    document.addEventListener("click", mark, true);
    window.addEventListener("popstate", mark);
    return () => {
      document.removeEventListener("click", mark, true);
      window.removeEventListener("popstate", mark);
    };
  }, []);

  useEffect(() => {
    const since = performance.now() - navStart.current;
    navStart.current = 0;
    if (since < 300) router.refresh();
  }, [pathname, router]);

  // Hauptseiten vorladen, sobald der Browser Luft hat
  useEffect(() => {
    const warm = () => WARM.forEach((href) => router.prefetch(href));
    const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 1500));
    idle(warm);
  }, [router]);

  useEffect(() => {
    const announce = (tables: string[]) => {
      const detail: LiveDetail = { tables, handled: false };
      window.dispatchEvent(new CustomEvent<LiveDetail>("os:live", { detail }));
      if (detail.handled) return;
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => router.refresh(), 250);
    };

    let es: EventSource | null = null;
    const open = () => {
      if (es || document.visibilityState !== "visible") return;
      es = new EventSource("/api/live");
      es.addEventListener("change", (e) => announce(String((e as MessageEvent).data).split(",").filter(Boolean)));
      es.onerror = () => {
        // 401 oder Server weg: der Browser versucht es selbst wieder, bei 401 nicht
        if (es?.readyState === EventSource.CLOSED) es = null;
      };
    };
    const close = () => {
      es?.close();
      es = null;
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        open();
        announce(["tasks", "board_columns", "projects", "areas"]); // was im Hintergrund passiert ist
      } else close();
    };
    open();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
      close();
    };
  }, [router]);

  return null;
}
