"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveNight, startNightNow } from "@/app/(app)/nachtschicht-actions";
import type { NightRun, NightSettings } from "@/lib/nachtschicht";
import { PROFIL } from "@/profil";

const STATUS: Record<string, string> = { fertig: "fertig", braucht_dich: "braucht dich", fehler: "abgebrochen", laeuft: "läuft" };
const time = (iso: string) => new Intl.DateTimeFormat("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: PROFIL.zeitzone }).format(new Date(iso));

export function NachtschichtSettings(p: { settings: NightSettings; queue: number; run: NightRun | null; ping: string | null; problem: { at: string; text: string } | null }) {
  const router = useRouter();
  const [s, setS] = useState(p.settings);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const macOk = p.ping && now - new Date(p.ping).getTime() < 20 * 60_000;

  async function save(next: typeof s) {
    setS(next);
    const r = await saveNight(next);
    setMsg(r.ok ? "Gespeichert" : r.error);
    router.refresh();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <p className="os-card-meta" style={{ margin: 0 }}>
        Zieh Karten im Board in die Spalte „Nachtschicht“. Dein Mac arbeitet sie nachts nacheinander mit Claude ab, ein zweiter Durchgang prüft jedes
        Ergebnis. Morgens liegen die Karten mit Stand in „Freigabe nötig“. Nachts wird nichts gesendet, gepusht, deployt oder bezahlt.
      </p>
      <label className="os-check-row">
        <input type="checkbox" checked={s.on} onChange={(e) => save({ ...s, on: e.target.checked })} />
        Jede Nacht automatisch starten
      </label>
      <div className="os-form-grid">
        <label htmlFor="ns-time">Start</label>
        <input id="ns-time" type="time" className="os-text-input" style={{ width: 120 }} value={s.time} onChange={(e) => setS({ ...s, time: e.target.value })} onBlur={() => save(s)} />
        <label htmlFor="ns-max">Höchstens</label>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input id="ns-max" type="number" min={1} max={12} className="os-text-input" style={{ width: 80 }} value={s.max} onChange={(e) => setS({ ...s, max: Number(e.target.value) })} onBlur={() => save(s)} />
          <span className="os-card-meta">Karten pro Nacht</span>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button
          type="button"
          className="os-btn os-timer-btn"
          disabled={busy || p.queue === 0}
          onClick={async () => {
            setBusy(true);
            const r = await startNightNow();
            setBusy(false);
            setMsg(r.ok ? "Ausgelöst. Dein Mac fängt beim nächsten Nachfragen an, spätestens in 5 Minuten." : r.error);
          }}
        >
          Jetzt starten
        </button>
        <span className="os-card-meta">{p.queue === 0 ? "Keine Karte in der Nachtschicht" : `${p.queue} ${p.queue === 1 ? "Karte wartet" : "Karten warten"}`}</span>
      </div>
      <span className="os-card-meta">
        Mac {p.ping ? `zuletzt erreichbar ${time(p.ping)}` : "hat sich noch nie gemeldet"}
        {p.ping && !macOk ? ". Läuft der Mac und ist er wach?" : ""}
      </span>
      {msg && <span className="os-saved" role="status">{msg}</span>}
      {p.problem && (
        <p className="os-error" role="alert" style={{ margin: 0 }}>
          {time(p.problem.at)}: Die Schicht konnte nicht starten. {p.problem.text}
        </p>
      )}
      {p.run && (
        <div className="os-stand-box">
          <h3 className="os-section-title">
            Letzte Schicht
            <span className="os-card-meta">{time(p.run.startedAt)}{p.run.endedAt ? "" : " · läuft"}</span>
          </h3>
          {p.run.items.length === 0 ? (
            <span className="os-card-meta">Keine Karten.</span>
          ) : (
            <ul className="os-list" style={{ gap: 8 }}>
              {p.run.items.map((i) => (
                <li key={`${i.taskId}-${i.title}`} style={{ fontSize: 14 }}>
                  <strong style={{ fontWeight: 600 }}>{i.title}</strong> <span className="os-card-meta">· {STATUS[i.status] ?? i.status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
