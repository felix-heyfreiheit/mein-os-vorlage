"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { createProjectOffline } from "@/lib/offline/actions";
import { isTemp, overlayProjects, usePendingKey } from "@/lib/offline/overlays";
import { formatRange } from "@/lib/format";
import type { Area, Project } from "@/lib/types";
import { STATUS_LABEL } from "@/lib/types";
import { colorKey, colorStyle } from "@/lib/farben";

export function progressOf(p: Pick<Project, "done" | "total">) {
  return p.total ? Math.round((p.done / p.total) * 100) : 0;
}

export function ProjectsView({ projects: fromServer, areas }: { projects: Project[]; areas: Area[] }) {
  // Offline angelegte oder geänderte Projekte gleich mit anzeigen
  const queueKey = usePendingKey();
  const projects = useMemo(() => (queueKey ? overlayProjects(fromServer) : fromServer), [fromServer, queueKey]);
  const router = useRouter();
  const [showAll, setShowAll] = useState(false);
  const [form, setForm] = useState<{ title: string; areaId: string; start: string; end: string; description: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const shown = showAll ? projects : projects.filter((p) => p.status !== "abgeschlossen");
  const area = (id: number | null) => areas.find((a) => a.id === id)?.name;

  return (
    <>
      <header className="os-header">
        <div>
          <div className="os-kicker">
            {projects.filter((p) => p.status === "aktiv").length} aktiv · {projects.filter((p) => p.status === "pausiert").length} pausiert
          </div>
          <h1 className="os-title">Projekte</h1>
        </div>
        <div className="os-header-tools">
          <div className="os-seg" role="group" aria-label="Auswahl">
            <button type="button" aria-pressed={!showAll} onClick={() => setShowAll(false)}>Laufend</button>
            <button type="button" aria-pressed={showAll} onClick={() => setShowAll(true)}>Alle</button>
          </div>
          <button type="button" className="os-btn" onClick={() => setForm({ title: "", areaId: "", start: "", end: "", description: "" })}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            Neues Projekt
          </button>
        </div>
      </header>

      {form && (
        <form
          className="os-card"
          aria-label="Neues Projekt"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!form.title.trim()) {
              setError("Gib dem Projekt einen Namen.");
              return;
            }
            setBusy(true);
            try {
              const p = await createProjectOffline({
                title: form.title,
                description: form.description,
                areaId: form.areaId ? Number(form.areaId) : null,
                startDate: form.start || null,
                endDate: form.end || null,
              });
              if (isTemp(p.id)) {
                // ohne Netz: Projekt steht in der Liste, die Detailseite gibt es nach dem Abgleich
                setForm(null);
                setBusy(false);
                return;
              }
              router.push(`/projekte/${p.id}`);
            } catch (err) {
              setError(err instanceof Error ? err.message : "Nicht gespeichert");
              setBusy(false);
            }
          }}
        >
          <h2 className="os-card-title">Neues Projekt</h2>
          <div className="os-field">
            <label htmlFor="np-title">Name</label>
            <input id="np-title" className="os-input" autoFocus value={form.title} onChange={(e) => { setForm({ ...form, title: e.target.value }); setError(null); }} />
          </div>
          <div className="os-dialog-row">
            <div className="os-field" style={{ flex: "1 1 180px" }}>
              <label htmlFor="np-area">Bereich (optional)</label>
              <select id="np-area" className="os-input" value={form.areaId} onChange={(e) => setForm({ ...form, areaId: e.target.value })}>
                <option value="">Kein Bereich</option>
                {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div className="os-field" style={{ flex: "1 1 150px" }}>
              <label htmlFor="np-start">Start (optional)</label>
              <input id="np-start" type="date" className="os-input" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
            </div>
            <div className="os-field" style={{ flex: "1 1 150px" }}>
              <label htmlFor="np-end">Ende (optional)</label>
              <input id="np-end" type="date" className="os-input" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
            </div>
          </div>
          <div className="os-field">
            <label htmlFor="np-desc">Worum geht es? (optional)</label>
            <textarea id="np-desc" className="os-notes" style={{ minHeight: 80 }} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" className="os-btn" disabled={busy}>{busy ? "Legt an …" : "Projekt anlegen"}</button>
            <button type="button" className="os-btn is-ghost" onClick={() => { setForm(null); setError(null); }}>Abbrechen</button>
          </div>
        </form>
      )}

      {shown.length === 0 && !form ? (
        <section className="os-card">
          <div className="os-empty">
            <strong>Noch keine Projekte</strong>
            <span>Leg dein erstes Projekt an. Tasks verbindest du danach im Projekt oder in der Task selbst.</span>
          </div>
        </section>
      ) : (
        <div className="os-grid">
          {shown.map((p) => {
            const pct = progressOf(p);
            const range = formatRange(p.startDate, p.endDate);
            return (
              <Link key={p.id} href={isTemp(p.id) ? "/projekte" : `/projekte/${p.id}`} className="os-card os-project" title={isTemp(p.id) ? "Wartet auf Abgleich, danach lässt es sich öffnen" : undefined}>
                <div className="os-card-head">
                  <h2 className="os-card-title" style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <span className="os-col-dot" data-color={colorKey(p.color)} style={{ ...colorStyle(p.color), width: 10, height: 10 }} />
                    {p.title}
                  </h2>
                  <span className="os-pill">{STATUS_LABEL[p.status]}</span>
                </div>
                <div className="os-card-meta">{[area(p.areaId), range].filter(Boolean).join(" · ") || "Ohne Bereich und Zeitraum"}</div>
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginTop: "auto" }}>
                  <span className="os-big">{pct}<span style={{ fontSize: 18 }}> %</span></span>
                  <span className="os-card-meta">{p.done} von {p.total} Tasks erledigt</span>
                </div>
                <div className="os-progress" data-color={colorKey(p.color)} style={colorStyle(p.color)} aria-label={`Fortschritt ${pct} Prozent`}><span style={{ width: `${pct}%` }} /></div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
