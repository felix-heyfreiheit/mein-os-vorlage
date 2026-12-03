"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { onSynced, syncNow } from "@/lib/offline/actions";
import { isOnline, probe, subscribeNet } from "@/lib/offline/net";
import { clearFailures, failures, pending, retryFailures, subscribe, type Failed } from "@/lib/offline/queue";
import "@/styles/offline.css";

// Alle Seiten, die der Service Worker im Hintergrund aktuell hält. Unterseiten (Projekte, Notizen,
// Videos, Einstellungen) findet er selbst über die Links auf diesen Seiten.
const WARM = [
  "/", "/inbox", "/tasks", "/projekte", "/youtube", "/kalender", "/ziele", "/journal", "/journal/checkin", "/habits",
  "/fokus", "/tasks?ansicht=kanban", "/rueckblicke", "/pipeline", "/notizen", "/einstellungen",
];
const WARM_EVERY = 10 * 60 * 1000;

function warm() {
  if (!isOnline() || document.visibilityState !== "visible") return;
  try {
    const last = Number(localStorage.getItem("fos-warm-at") || 0);
    if (Date.now() - last < WARM_EVERY) return;
    localStorage.setItem("fos-warm-at", String(Date.now()));
  } catch {}
  navigator.serviceWorker?.ready.then((reg) => reg.active?.postMessage({ type: "warm", urls: WARM })).catch(() => {});
}

// Kleine Anzeige unten links: offline, wartende Änderungen, Abgleich, Fehler beim Abgleich.
export function OfflineStatus() {
  const router = useRouter();
  const online = useSyncExternalStore(subscribeNet, isOnline, () => true);
  const count = useSyncExternalStore(subscribe, () => pending().length, () => 0);
  const failedRaw = useSyncExternalStore(subscribe, () => JSON.stringify(failures()), () => "[]");
  const failed = JSON.parse(failedRaw) as Failed[];
  const [syncing, setSyncing] = useState(false);

  // Abgleich: beim Start, wenn das Netz zurückkommt, beim Zurückholen der App und alle 30 Sekunden
  useEffect(() => {
    let alive = true;
    const go = async () => {
      await probe();
      if (!pending().length || !isOnline()) return;
      setSyncing(true);
      try {
        await syncNow();
      } finally {
        if (alive) setSyncing(false);
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void go();
        warm();
      }
    };
    void go();
    warm();
    window.addEventListener("online", go);
    document.addEventListener("visibilitychange", onVisible);
    const t = setInterval(() => {
      void go();
      warm();
    }, 30_000);
    const off = onSynced(() => router.refresh());
    // Neue Änderung in der Warteschlange heißt meist: Netz weg. Dann gleich nachsehen.
    const offQueue = subscribe(() => void probe());
    return () => {
      alive = false;
      window.removeEventListener("online", go);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(t);
      off();
      offQueue();
    };
  }, [router]);

  const changes = count === 1 ? "1 Änderung" : `${count} Änderungen`;
  let text: string | null = null;
  const wait = count === 1 ? "wartet" : "warten";
  if (!online) text = count ? `Offline · ${changes} ${wait}` : "Offline · letzter Stand";
  else if (count) text = syncing ? `Gleiche ${changes} ab` : `${changes} ${wait} auf Abgleich`;

  if (!text && !failed.length) return null;
  return (
    <div className="os-offline" role="status" aria-live="polite">
      {text && (
        <span className={`os-offline-pill${online ? "" : " is-off"}`}>
          <span className="os-offline-dot" aria-hidden="true" />
          {text}
        </span>
      )}
      {failed.length > 0 && (
        <span className="os-offline-pill is-fail">
          <span title={failed.map((f) => f.text).join("\n")}>
            {failed.length === 1 ? "1 Änderung ließ sich nicht übernehmen" : `${failed.length} Änderungen ließen sich nicht übernehmen`}
          </span>
          {failed.some((f) => f.entry) && (
            <button type="button" className="os-offline-retry" onClick={() => { retryFailures(); void syncNow(); }}>Nochmal versuchen</button>
          )}
          <button type="button" onClick={clearFailures} aria-label="Verwerfen" title="Verwerfen">×</button>
        </span>
      )}
    </div>
  );
}
