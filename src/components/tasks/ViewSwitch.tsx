"use client";

import Link from "next/link";

// Ansichten der Tasks-Seite (23.11.2026): Kanban und Tabelle für alle Spalten,
// „Planen“ legt Aufgaben auf Tage (früher Fokus → Planen). Alle drei arbeiten auf denselben Aufgaben.
// Reihenfolge Planen, Kanban, Tabelle, und /tasks öffnet Planen (24.11.2026).
export type TaskViewName = "kanban" | "tabelle" | "planen";
const ORDER: TaskViewName[] = ["planen", "kanban", "tabelle"];

const ICONS: Record<TaskViewName, React.ReactNode> = {
  kanban: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="7" rx="1.5" /></svg>
  ),
  tabelle: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
  ),
  planen: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
  ),
};
const LABELS: Record<TaskViewName, string> = { kanban: "Kanban", tabelle: "Tabelle", planen: "Planen" };
const HREF: Record<TaskViewName, string> = { kanban: "/tasks?ansicht=kanban", tabelle: "/tasks?ansicht=tabelle", planen: "/tasks" };

// onPick: Kanban und Tabelle wechseln ohne Laden (gleiche Daten), Planen ist ein Link (eigene Daten vom Server)
export function ViewSwitch({ view, onPick }: { view: TaskViewName; onPick?: (v: "kanban" | "tabelle") => void }) {
  return (
    <div className="os-seg" role="group" aria-label="Ansicht">
      {ORDER.map((v) =>
        onPick && v !== "planen" ? (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => onPick(v)}>
            {ICONS[v]}
            <span className="os-seg-label">{LABELS[v]}</span>
          </button>
        ) : (
          <Link key={v} href={HREF[v]} aria-current={view === v ? "page" : undefined}>
            {ICONS[v]}
            <span className="os-seg-label">{LABELS[v]}</span>
          </Link>
        ),
      )}
    </div>
  );
}
