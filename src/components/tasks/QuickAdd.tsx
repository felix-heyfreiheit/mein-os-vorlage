"use client";

import { useEffect, useRef, useState } from "react";
import type { Area, ProjectRef } from "@/lib/types";
import { PRIORITY_LABEL } from "@/lib/types";
import { TitleInput } from "./TitleInput";

export type QuickAddValue = { title: string; areaId: number | null; projectId: number | null; dueDate: string | null; priority: number };

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Schnelleingabe: Titel tippen, Enter. Bereich, Projekt, Fälligkeit und Priorität optional.
// Am Handy (Karte 99) ein Blatt von unten, das über der Tastatur sitzt, Fälligkeit und Priorität per Tippen.
export function QuickAdd({
  areas,
  projects,
  defaults,
  today,
  onSubmit,
  onClose,
}: {
  areas: Area[];
  projects: ProjectRef[];
  defaults?: Partial<QuickAddValue>;
  today: string;
  onSubmit: (v: QuickAddValue) => Promise<void>;
  onClose: () => void;
}) {
  const [v, setV] = useState<QuickAddValue>({
    title: "",
    areaId: defaults?.areaId ?? null,
    projectId: defaults?.projectId ?? null,
    dueDate: defaults?.dueDate ?? null,
    priority: defaults?.priority ?? 0,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const ref = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tomorrow = addDays(today, 1);
  // onClose kommt inline. Hinge der Effekt daran, sprang der Fokus nach jedem Anlegen zurück in den Titel.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    document.documentElement.classList.add("os-lock");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    document.addEventListener("keydown", onKey);
    // iOS legt die Tastatur über fixierte Elemente. Der sichtbare Bereich (visualViewport) sagt, wie viel sie verdeckt,
    // das Blatt rückt um genau so viel nach oben.
    const vv = window.visualViewport;
    const fit = () => {
      if (!vv || !wrapRef.current) return;
      const covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      wrapRef.current.style.setProperty("--kb", `${Math.round(covered)}px`);
    };
    fit();
    vv?.addEventListener("resize", fit);
    vv?.addEventListener("scroll", fit);
    return () => {
      document.removeEventListener("keydown", onKey);
      vv?.removeEventListener("resize", fit);
      vv?.removeEventListener("scroll", fit);
      document.documentElement.classList.remove("os-lock");
    };
  }, []);

  const set = (patch: Partial<QuickAddValue>) => setV((cur) => ({ ...cur, ...patch }));

  return (
    <div className="os-dialog-wrap os-qa-wrap" ref={wrapRef} onClick={onClose}>
      <form
        className="os-dialog os-qa"
        role="dialog"
        aria-modal="true"
        aria-labelledby="qa-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          const title = v.title.trim();
          if (!title) {
            setError("Gib der Task einen Titel.");
            ref.current?.focus();
            return;
          }
          setBusy(true);
          try {
            await onSubmit({ ...v, title });
            setV((cur) => ({ ...cur, title: "" }));
            setAdded((a) => [title, ...a].slice(0, 3));
            setError(null);
            ref.current?.focus({ preventScroll: true });
          } catch (err) {
            setError(err instanceof Error ? err.message : "Nicht gespeichert");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="os-qa-grip" aria-hidden="true" />
        <div className="os-qa-head">
          <h2 id="qa-title" className="os-card-title">Neue Task</h2>
          <button type="button" className="os-btn is-ghost is-sm" onClick={onClose}>Fertig</button>
        </div>
        <label htmlFor="qa-input" className="sr-only">Titel</label>
        <div className="os-qa-line">
          <TitleInput
            id="qa-input"
            inputRef={ref}
            className="os-input"
            placeholder="Was ist zu tun? # Projekt, / Bereich"
            autoFocus
            autoComplete="off"
            autoCapitalize="sentences"
            enterKeyHint="go"
            value={v.title}
            onValueChange={(title) => {
              set({ title });
              setError(null);
            }}
            projects={projects}
            areas={areas}
            onPick={(x) => set(x)}
          />
          <button type="submit" className="os-btn os-qa-send" disabled={busy} aria-label="Anlegen">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
            <span className="os-qa-send-label">{busy ? "Speichert …" : "Anlegen"}</span>
          </button>
        </div>
        {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}

        <div className="os-qa-chips" role="group" aria-label="Fällig">
          <span className="os-qa-label">Fällig</span>
          <button type="button" className="os-qa-chip" aria-pressed={v.dueDate === today} onClick={() => set({ dueDate: v.dueDate === today ? null : today })}>Heute</button>
          <button type="button" className="os-qa-chip" aria-pressed={v.dueDate === tomorrow} onClick={() => set({ dueDate: v.dueDate === tomorrow ? null : tomorrow })}>Morgen</button>
          <label className={`os-qa-chip os-qa-date${v.dueDate && v.dueDate !== today && v.dueDate !== tomorrow ? " is-on" : ""}`}>
            <span>{v.dueDate && v.dueDate !== today && v.dueDate !== tomorrow ? new Date(`${v.dueDate}T12:00:00Z`).toLocaleDateString("de-DE", { day: "numeric", month: "short", timeZone: "UTC" }) : "Datum"}</span>
            <input
              type="date"
              aria-label="Datum wählen"
              value={v.dueDate ?? ""}
              onClick={(e) => {
                // Am Mac öffnet ein Klick ins Feld sonst nicht die Auswahl
                try {
                  e.currentTarget.showPicker();
                } catch {}
              }}
              onChange={(e) => set({ dueDate: e.target.value || null })}
            />
          </label>
        </div>

        <div className="os-qa-chips" role="group" aria-label="Priorität">
          <span className="os-qa-label">Priorität</span>
          {PRIORITY_LABEL.map((l, i) =>
            i === 0 ? null : (
              <button key={l} type="button" className="os-qa-chip" aria-pressed={v.priority === i} onClick={() => set({ priority: v.priority === i ? 0 : i })}>{l}</button>
            ),
          )}
        </div>

        <div className="os-qa-selects">
          <label className="os-qa-field">
            <span className="os-qa-label">Bereich</span>
            <select className="os-select" value={v.areaId ?? ""} onChange={(e) => set({ areaId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Kein Bereich</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label className="os-qa-field">
            <span className="os-qa-label">Projekt</span>
            <select className="os-select" value={v.projectId ?? ""} onChange={(e) => set({ projectId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Kein Projekt</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </label>
        </div>

        <p className="os-card-meta os-qa-hint" style={{ margin: 0 }} aria-live="polite">
          {added.length > 0 ? `Angelegt: ${added.join(", ")}` : "Landet in der Inbox. # wählt ein Projekt, / einen Bereich. Enter legt an, das Fenster bleibt offen."}
        </p>
      </form>
    </div>
  );
}
