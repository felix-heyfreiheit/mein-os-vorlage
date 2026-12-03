"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { removePushSubscription, savePushPrefsAction, savePushSubscription, sendTestPush } from "@/app/(app)/inbox-actions";
import type { PushPrefs, Subscription } from "@/lib/push";
import { PROFIL } from "@/profil";

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Macintosh/.test(ua)) return /Chrome/.test(ua) ? "Mac (Chrome)" : "Mac (Safari)";
  if (/Android/.test(ua)) return "Android";
  return "Gerät";
}

// Benachrichtigungen: Gerät anmelden, Morgen-Push, Entscheidungsfenster, Sofort-Meldung
export function PushSettings({ publicKey, prefs, devices }: { publicKey: string | null; prefs: PushPrefs; devices: Subscription[] }) {
  const router = useRouter();
  const [p, setP] = useState(prefs);
  const [windows, setWindows] = useState(prefs.windows.join(", "));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [support, setSupport] = useState<"ja" | "nein" | "ios-installieren" | "mac-app" | "?">("?");

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const ios = /iPhone|iPad/.test(navigator.userAgent);
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    // In der Mac-App kommen Mitteilungen über die App selbst (kein Web-Push in der eingebetteten Ansicht)
    const macApp = /MeinOSMac\//.test(navigator.userAgent);
    // Einmalige Erkennung nach dem Laden (im Server unbekannt)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupport(macApp ? "mac-app" : ios && !standalone ? "ios-installieren" : ok ? "ja" : "nein");
  }, []);

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, okText?: string) {
    setMsg(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) setMsg({ ok: false, text: r.error ?? "Das hat nicht geklappt." });
      else {
        if (okText) setMsg({ ok: true, text: okText });
        router.refresh();
      }
    });
  }

  async function enable(): Promise<{ ok: boolean; error?: string }> {
    if (!publicKey) return { ok: false, error: "Push ist auf dem Server noch nicht eingerichtet." };
    const perm = await Notification.requestPermission();
    if (perm !== "granted") return { ok: false, error: `Benachrichtigungen sind für ${PROFIL.os} nicht erlaubt. In den Einstellungen des Geräts freigeben.` };
    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
    const r = await savePushSubscription(sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } }, deviceLabel());
    return r.ok ? { ok: true } : r;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {support === "ios-installieren" && (
        <p className="os-card-meta" style={{ margin: 0 }}>
          Am iPhone gehen Benachrichtigungen nur in der App vom Home-Bildschirm. Öffne {PROFIL.os} dort und aktiviere sie hier.
        </p>
      )}
      {support === "nein" && <p className="os-card-meta" style={{ margin: 0 }}>Dieser Browser kann keine Push-Benachrichtigungen.</p>}

      <ul className="os-list">
        {devices.map((d) => (
          <li key={d.id} className="os-list-item">
            <span className="os-dot is-live" aria-hidden="true" />
            <span className="grow">{d.label}</span>
            <button type="button" className="os-next-btn" onClick={() => run(() => removePushSubscription(d.id))}>Entfernen</button>
          </li>
        ))}
      </ul>
      <div className="os-dialog-row">
        {support === "ja" && (
          <button type="button" className="os-btn" disabled={pending} onClick={() => run(enable, "Dieses Gerät bekommt jetzt Benachrichtigungen.")}>
            Auf diesem Gerät aktivieren
          </button>
        )}
        {support === "mac-app" && (
          <span className="os-card-meta">In der Mac-App sind Mitteilungen automatisch an. Sie kommen innerhalb einer Minute.</span>
        )}
        {(devices.length > 0 || support === "mac-app") && (
          <button type="button" className="os-btn is-ghost" disabled={pending} onClick={() => run(sendTestPush, "Testnachricht geschickt.")}>
            Testnachricht
          </button>
        )}
      </div>

      <form
        className="os-form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => savePushPrefsAction({ ...p, windows: windows.split(/[,\s]+/).filter(Boolean) }), "Gespeichert.");
        }}
      >
        <span className="os-form-label">Morgen-Push</span>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <label className="os-check-row">
            <input type="checkbox" checked={p.morningOn} onChange={(e) => setP({ ...p, morningOn: e.target.checked })} />
            an
          </label>
          <input type="time" aria-label="Uhrzeit Morgen-Push" className="os-text-input" style={{ width: 110 }} value={p.morning} onChange={(e) => setP({ ...p, morning: e.target.value })} />
        </div>
        <span className="os-form-label">Entscheidungen</span>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <label className="os-check-row">
            <input type="checkbox" checked={p.windowsOn} onChange={(e) => setP({ ...p, windowsOn: e.target.checked })} />
            gesammelt zu festen Zeiten
          </label>
          <input aria-label="Entscheidungsfenster" className="os-text-input" value={windows} onChange={(e) => setWindows(e.target.value)} placeholder="11:00, 15:00, 18:00" />
        </div>
        <span className="os-form-label">Sofort</span>
        <label className="os-check-row">
          <input type="checkbox" checked={p.urgent} onChange={(e) => setP({ ...p, urgent: e.target.checked })} />
          wenn eine Claude-Session blockiert ist
        </label>
        <span />
        <button type="submit" className="os-btn" style={{ justifySelf: "start" }} disabled={pending}>Speichern</button>
      </form>
      <p className="os-card-meta" style={{ margin: 0 }}>Während eines Fokus hält das OS die Meldungen zurück und schickt sie danach.</p>
      {msg && <p className={msg.ok ? "os-card-meta" : "os-error"} role="status" style={{ margin: 0 }}>{msg.text}</p>}
    </div>
  );
}
