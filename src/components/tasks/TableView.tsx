"use client";

import { Avatar } from "../Avatar";
import { useMemo, useState } from "react";
import { formatDue, isOverdue } from "@/lib/format";
import type { Area, Column, ProjectRef, Task } from "@/lib/types";
import { OWNER_LABEL, PRIORITY_LABEL } from "@/lib/types";
import type { TaskPatch } from "@/app/(app)/actions";
import { colorKey, colorStyle } from "@/lib/farben";

type SortKey = "title" | "area" | "project" | "status" | "due" | "priority" | "owner";

type Props = {
  columns: Column[];
  tasks: Task[];
  areas: Area[];
  projects: ProjectRef[];
  today: string;
  onOpen: (id: number) => void;
  onBulk: (ids: number[], patch: TaskPatch) => void;
  onBulkDelete: (ids: number[]) => void;
};

export function TableView(p: Props) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "priority", dir: -1 });
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);

  const col = (id: number) => p.columns.find((c) => c.id === id);
  const area = (id: number | null) => p.areas.find((a) => a.id === id)?.name ?? "";
  const project = (id: number | null) => p.projects.find((x) => x.id === id)?.title ?? "";
  const doneCol = p.columns.find((c) => c.role === "done");

  const rows = useMemo(() => {
    const colIndex = new Map(p.columns.map((c, i) => [c.id, i]));
    const val = (t: Task): string | number => {
      switch (sort.key) {
        case "title": return t.title.toLowerCase();
        case "area": return area(t.areaId).toLowerCase() || "~";
        case "project": return project(t.projectId).toLowerCase() || "~";
        case "status": return colIndex.get(t.columnId) ?? 99;
        case "due": return t.dueDate ?? "9999";
        case "priority": return t.priority;
        case "owner": return t.owner;
      }
    };
    return [...p.tasks].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      if (va < vb) return -1 * sort.dir;
      if (va > vb) return 1 * sort.dir;
      return a.position - b.position;
    });
    // area/project hängen an den Listen in p
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.tasks, p.columns, p.areas, p.projects, sort]);

  const ids = [...sel].filter((id) => p.tasks.some((t) => t.id === id));
  const toggle = (id: number) => {
    const next = new Set(sel);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSel(next);
  };
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));

  const head = (key: SortKey, label: string) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => setSort({ key, dir: sort.key === key ? (sort.dir === 1 ? -1 : 1) : 1 })}>
        {label}
        {sort.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
      </button>
    </th>
  );

  return (
    <section className="os-card" style={{ padding: "8px 8px 12px" }} aria-label="Tasks als Tabelle">
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 12px 8px" }}>
        {ids.length > 0 ? (
          <div className="os-bulk">
            <span style={{ fontSize: 13, fontWeight: 500, marginRight: 4 }}>{ids.length} ausgewählt</span>
            {doneCol && (
              <button type="button" className="is-primary" onClick={() => { p.onBulk(ids, { columnId: doneCol.id }); setSel(new Set()); }}>
                Erledigt
              </button>
            )}
            <label className="sr-only" htmlFor="bulk-col">Status setzen</label>
            <select id="bulk-col" className="os-select" value="" onChange={(e) => { if (e.target.value) { p.onBulk(ids, { columnId: Number(e.target.value) }); setSel(new Set()); } }}>
              <option value="">Status …</option>
              {p.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <label className="sr-only" htmlFor="bulk-prio">Priorität setzen</label>
            <select id="bulk-prio" className="os-select" value="" onChange={(e) => { if (e.target.value !== "") { p.onBulk(ids, { priority: Number(e.target.value) }); setSel(new Set()); } }}>
              <option value="">Priorität …</option>
              {PRIORITY_LABEL.map((l, i) => <option key={l} value={i}>{l}</option>)}
            </select>
            <label className="sr-only" htmlFor="bulk-owner">Verantwortlich setzen</label>
            <select id="bulk-owner" className="os-select" value="" onChange={(e) => { if (e.target.value) { p.onBulk(ids, { owner: e.target.value as Task["owner"] }); setSel(new Set()); } }}>
              <option value="">Verantwortlich …</option>
              {(Object.keys(OWNER_LABEL) as Task["owner"][]).map((o) => <option key={o} value={o}>{OWNER_LABEL[o]}</option>)}
            </select>
            {confirmDelete ? (
              <button type="button" onClick={() => { p.onBulkDelete(ids); setSel(new Set()); setConfirmDelete(false); }}>Wirklich löschen</button>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)}>Löschen</button>
            )}
            <button type="button" aria-label="Auswahl aufheben" onClick={() => { setSel(new Set()); setConfirmDelete(false); }}>✕</button>
          </div>
        ) : (
          <span className="os-card-meta">{rows.length} Tasks · Spaltenkopf anklicken zum Sortieren</span>
        )}
      </div>
      <div className="os-table-wrap">
        <table className="os-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: 28 }}>
                <button
                  type="button"
                  className="os-box"
                  role="checkbox"
                  aria-checked={allOn}
                  aria-label="Alle auswählen"
                  onClick={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.id)))}
                >
                  {allOn && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>}
                </button>
              </th>
              {head("title", "Aufgabe")}
              {head("area", "Bereich")}
              {head("project", "Projekt")}
              {head("owner", "Verantwortlich")}
              {head("status", "Status")}
              {head("due", "Fällig")}
              {head("priority", "Priorität")}
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const c = col(t.columnId);
              const on = sel.has(t.id);
              const late = c?.role !== "done" && isOverdue(t.dueDate, p.today);
              return (
                <tr key={t.id} className={on ? "is-selected" : undefined} onClick={() => p.onOpen(t.id)}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <button type="button" className="os-box" role="checkbox" aria-checked={on} aria-label={`Auswählen: ${t.title}`} onClick={() => toggle(t.id)}>
                      {on && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>}
                    </button>
                  </td>
                  <td className={`is-title${c?.role === "done" ? " is-done" : ""}`}>{t.title}</td>
                  <td>{area(t.areaId) && <span className="os-tag" data-color={colorKey(p.areas.find((a) => a.id === t.areaId)?.color)} style={colorStyle(p.areas.find((a) => a.id === t.areaId)?.color)}>{area(t.areaId)}</span>}</td>
                  <td>{project(t.projectId) && <span className="os-tag" data-color={colorKey(p.projects.find((x) => x.id === t.projectId)?.color)} style={colorStyle(p.projects.find((x) => x.id === t.projectId)?.color)}>{project(t.projectId)}</span>}</td>
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <Avatar owner={t.owner} />
                      {OWNER_LABEL[t.owner]}
                    </span>
                  </td>
                  <td><span className="os-status-pill" data-role={c?.role ?? undefined}>{c?.name}</span></td>
                  <td style={{ fontVariantNumeric: "tabular-nums", fontWeight: late ? 600 : 400 }}>{late ? "Überfällig · " : ""}{formatDue(t.dueDate, p.today)}</td>
                  <td>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <span className="os-prio" data-p={t.priority}>{[1, 2, 3].map((i) => <span key={i} className={i <= t.priority ? "on" : ""} />)}</span>
                      <span style={{ color: "var(--muted)" }}>{PRIORITY_LABEL[t.priority]}</span>
                    </span>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr><td colSpan={8} style={{ color: "var(--muted)", cursor: "default" }}>Keine Tasks für diese Auswahl.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
