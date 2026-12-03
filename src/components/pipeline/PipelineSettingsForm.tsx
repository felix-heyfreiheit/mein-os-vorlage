"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  removeNotionKeyAction,
  saveNotionKeyAction,
  savePipelineSettingsAction,
  syncPipelineAction,
} from "@/app/(app)/pipeline-actions";
import type { PipelineSettings } from "@/lib/pipeline";
import { PROFIL } from "@/profil";

const when = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: PROFIL.zeitzone }).format(new Date(iso));

// Notion-Zugang (nur lesend) und Ziel der Pipeline
export function PipelineSettingsForm(p: { hint: string | null; settings: PipelineSettings; lastSync: string | null; problem: string | null; count: number | null }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [s, setS] = useState({ ...p.settings, ziel: String(p.settings.ziel), tage: String(p.settings.tage) });
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) =>
    start(async () => {
      setError(null);
      setMsg(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? "Hat nicht geklappt");
      else setMsg(ok);
      router.refresh();
    });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {p.hint ? (
        <div className="os-list-item">
          <span className="os-dot is-live" aria-hidden="true" />
          <span className="grow">Notion verbunden, Schlüssel endet auf {p.hint}</span>
          {confirm ? (
            <>
              <button type="button" className="os-next-btn os-danger" onClick={() => { setConfirm(false); run(removeNotionKeyAction, "Schlüssel entfernt"); }}>Entfernen</button>
              <button type="button" className="os-next-btn" onClick={() => setConfirm(false)}>Nein</button>
            </>
          ) : (
            <button type="button" className="os-next-btn" onClick={() => setConfirm(true)}>Entfernen</button>
          )}
        </div>
      ) : (
        <ol className="os-steps">
          <li>
            Unter <a href="https://www.notion.so/profile/integrations" target="_blank" rel="noreferrer">Notion Integrationen</a> eine interne Integration „{PROFIL.os}“ anlegen.
            Fähigkeiten: nur „Inhalte lesen“, keine Nutzerinfos.
          </li>
          <li>In Notion die Datenbank „Freelancing-Kunden“ öffnen, oben rechts auf die drei Punkte, Verbindungen, „{PROFIL.os}“ hinzufügen.</li>
          <li>Den Schlüssel der Integration hier einfügen. Er beginnt mit ntn_.</li>
        </ol>
      )}
      <form
        style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const r = await saveNotionKeyAction(key);
            if (!r.ok) return r;
            setKey("");
            return syncPipelineAction();
          }, "Gespeichert und abgeglichen");
        }}
      >
        <label htmlFor="notion-key" className="sr-only">Notion-Schlüssel</label>
        <input id="notion-key" type="password" className="os-text-input" style={{ flex: "1 1 240px" }} value={key} onChange={(e) => setKey(e.target.value)} placeholder={p.hint ? "Neuen Schlüssel einfügen" : "ntn_…"} autoComplete="off" />
        <button type="submit" className="os-btn" disabled={pending || !key.trim()}>Speichern</button>
      </form>

      <form
        className="os-form-grid"
        style={{ gridTemplateColumns: "150px minmax(0, 1fr)" }}
        onSubmit={(e) => {
          e.preventDefault();
          run(() => savePipelineSettingsAction({ ...s, ziel: Number(s.ziel.replace(/\./g, "")), tage: Number(s.tage) }), "Gespeichert");
        }}
      >
        <label htmlFor="pl-db">Notion-Datenbank</label>
        <input id="pl-db" className="os-text-input" value={s.databaseId} onChange={(e) => setS({ ...s, databaseId: e.target.value })} placeholder="Link oder ID" />
        <label htmlFor="pl-ziel">Ziel (€ netto)</label>
        <input id="pl-ziel" className="os-text-input" inputMode="numeric" style={{ width: 140 }} value={s.ziel} onChange={(e) => setS({ ...s, ziel: e.target.value })} />
        <label htmlFor="pl-ab">Zählt von</label>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input id="pl-ab" type="date" className="os-text-input" style={{ width: 160 }} value={s.ab} onChange={(e) => setS({ ...s, ab: e.target.value })} />
          <label htmlFor="pl-bis" className="os-card-meta">bis</label>
          <input id="pl-bis" type="date" className="os-text-input" style={{ width: 160 }} value={s.bis} onChange={(e) => setS({ ...s, bis: e.target.value })} />
        </div>
        <label htmlFor="pl-tage">Gelb nach</label>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input id="pl-tage" className="os-text-input" inputMode="numeric" style={{ width: 80 }} value={s.tage} onChange={(e) => setS({ ...s, tage: e.target.value })} />
          <span className="os-card-meta">Tagen ohne Kontakt (in Umsetzung doppelt so lange)</span>
        </div>
        <span />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="submit" className="os-btn" disabled={pending}>Speichern</button>
          <button type="button" className="os-next-btn is-md" disabled={pending || !p.hint} onClick={() => run(syncPipelineAction, "Abgeglichen")}>Jetzt abgleichen</button>
        </div>
      </form>
      <span className="os-card-meta">
        {p.lastSync ? `Zuletzt abgeglichen ${when(p.lastSync)}${p.count != null ? `, ${p.count} Deals` : ""}. ` : "Noch nie abgeglichen. "}
        Das OS liest alle 30 Minuten, nur lesend. Kontaktdaten werden nicht übernommen.
      </span>
      {msg && <span className="os-saved" role="status">{msg}</span>}
      {(error || p.problem) && <p className="os-error" role="alert" style={{ margin: 0 }}>{error || p.problem}</p>}
    </div>
  );
}
