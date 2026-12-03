"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TaskPatch } from "@/app/(app)/actions";
import { COLUMN_SORTS, type Area, type Column, type ColumnSort, type ProjectRef, type Task } from "@/lib/types";
import { between, landing, sortColumn } from "@/lib/board-sort";
import { ColorPicker } from "../ColorPicker";
import { TaskCard } from "./TaskCard";
import { CardQuickMenu, type CardAnchor } from "./CardQuickMenu";
import { TitleInput, type TitlePick } from "./TitleInput";
import { colorKey, colorStyle } from "@/lib/farben";
import { startNightNow } from "@/app/(app)/nachtschicht-actions";

type Props = {
  columns: Column[];
  tasks: Task[];
  areas: Area[];
  projects: ProjectRef[];
  today: string;
  nightTime?: string | null; // Startzeit der Nachtschicht, null = aus
  nightStall?: string | null; // Hinweis, wenn die Schicht hätte laufen sollen, aber nicht gestartet ist
  claudeHint?: string | null; // Warnung, wenn Aufträge in „Bei Claude“ warten und der Mac schweigt
  onOpen: (id: number) => void;
  onMove: (taskId: number, columnId: number, position: number) => void;
  onCreate: (columnId: number, title: string, extra: TitlePick) => void;
  onPatch: (taskId: number, patch: TaskPatch) => void;
  onDelete: (taskId: number) => void;
  onRenameColumn: (id: number, name: string) => void;
  onColorColumn: (id: number, color: string | null) => void;
  onSortColumn: (id: number, sort: ColumnSort) => void;
  onMoveColumn: (id: number, position: number) => void;
  onDeleteColumn: (id: number) => void;
  onAddColumn: (name: string) => void;
};

// Karte, wie sie in der Zielspalte einsortiert wird: „Erledigt“ setzt den Zeitpunkt, alles andere löscht ihn (wie updateTask auf dem Server)
function asIn(task: Task, col: Column): Task {
  return { ...task, completedAt: col.role === "done" ? (task.completedAt ?? new Date().toISOString()) : null };
}

// Touchscreen: Karten nicht per HTML-Ziehen bewegen (das kollidiert mit langem Drücken), dafür „Verschieben nach“ im Schnellmenü
const coarseQuery = () => window.matchMedia("(pointer: coarse)");
function subscribeCoarse(cb: () => void) {
  const m = coarseQuery();
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}

export function KanbanView(p: Props) {
  const coarse = useSyncExternalStore(subscribeCoarse, () => coarseQuery().matches, () => false);
  const [quick, setQuick] = useState<{ id: number; anchor: CardAnchor } | null>(null);
  const closeQuick = useCallback(() => setQuick(null), []);
  const quickTask = quick ? (p.tasks.find((t) => t.id === quick.id) ?? null) : null;
  // Karte ziehen: wo sie landet (Spalte, Karte darunter, neue Position)
  const [dragId, setDragId] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ col: number; before: number | null; position: number } | null>(null);
  // Spalte ziehen (am Kopf): vor welcher Spalte sie landet, null = ganz rechts
  const [colDrag, setColDrag] = useState<number | null>(null);
  const [colDrop, setColDrop] = useState<{ before: number | null } | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [draftPick, setDraftPick] = useState<{ projectId: number | null; areaId: number | null }>({ projectId: null, areaId: null });
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [newCol, setNewCol] = useState<string | null>(null);

  const areaOf = (id: number | null) => p.areas.find((a) => a.id === id);
  const projectOf = (id: number | null) => p.projects.find((x) => x.id === id);
  const sorted = (col: Column) => sortColumn(p.tasks.filter((t) => t.columnId === col.id), col.sort);
  const dragged = dragId == null ? null : (p.tasks.find((t) => t.id === dragId) ?? null);

  // Einfügestelle aus der Mausposition: vor der ersten Karte, deren Mitte unter dem Zeiger liegt
  function cardOver(e: React.DragEvent<HTMLElement>, col: Column) {
    if (!dragged) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const list = sorted(col).filter((t) => t.id !== dragged.id);
    const cards = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-card-id]")).filter((el) => Number(el.dataset.cardId) !== dragged.id);
    let at = cards.findIndex((el) => {
      const r = el.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    if (at < 0) at = list.length;
    const spot = landing(list, asIn(dragged, col), col.sort, at);
    if (dropTarget?.col !== col.id || dropTarget.before !== spot.before || dropTarget.position !== spot.position) setDropTarget({ col: col.id, ...spot });
  }

  // Abhaken: nach „Erledigt“ (oben); Haken weg: nach „Heute“ (dort in seiner Gruppe ans Ende)
  function toggleDone(t: Task) {
    const col = p.columns.find((c) => c.id === t.columnId);
    const target = col?.role === "done" ? (p.columns.find((c) => c.role === "today") ?? p.columns[0]) : p.columns.find((c) => c.role === "done");
    if (target) moveTo(t, target);
  }

  function moveTo(t: Task, target: Column) {
    const list = sorted(target).filter((x) => x.id !== t.id);
    p.onMove(t.id, target.id, landing(list, asIn(t, target), target.sort, target.role === "done" ? 0 : list.length).position);
  }

  function dropCard(col: Column) {
    if (!dragged) return;
    const spot =
      dropTarget?.col === col.id
        ? dropTarget
        : landing(sorted(col).filter((t) => t.id !== dragged.id), asIn(dragged, col), col.sort, Number.MAX_SAFE_INTEGER);
    if (dragged.columnId !== col.id || dragged.position !== spot.position) p.onMove(dragged.id, col.id, spot.position);
    setDragId(null);
    setDropTarget(null);
  }

  // Spalte ziehen: linke Hälfte = davor, rechte Hälfte = dahinter
  function colOver(e: React.DragEvent<HTMLElement>, ci: number) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const r = e.currentTarget.getBoundingClientRect();
    const before = e.clientX < r.left + r.width / 2 ? p.columns[ci].id : (p.columns[ci + 1]?.id ?? null);
    if (colDrop?.before !== before) setColDrop({ before });
  }

  // Spalte vor eine andere setzen (null = ganz rechts)
  function placeColumn(id: number, before: number | null) {
    const others = p.columns.filter((c) => c.id !== id);
    const i = before == null ? others.length : others.findIndex((c) => c.id === before);
    if (i < 0) return;
    const order = [...others.slice(0, i).map((c) => c.id), id, ...others.slice(i).map((c) => c.id)];
    if (order.every((cid, k) => p.columns[k]?.id === cid)) return; // gleiche Stelle
    p.onMoveColumn(id, between(others[i - 1], others[i]));
  }

  function dropColumn() {
    if (colDrag != null && colDrop) placeColumn(colDrag, colDrop.before);
    setColDrag(null);
    setColDrop(null);
  }

  // Seitlich wischen (Trackpad) oder Shift+Mausrad über einer Spalte scrollt das ganze Board.
  // Sonst schluckt die senkrecht scrollende Spalte die Bewegung.
  const boardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    function onWheel(e: WheelEvent) {
      if (e.ctrlKey || !board) return; // Zoom per Pinch nicht anfassen
      const target = e.target as Element | null;
      if (!target?.closest(".os-col")) return; // außerhalb der Spalten scrollt der Browser selbst
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? board.clientWidth : 1;
      let dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      if (e.shiftKey && dx === 0) dx = dy;
      else if (Math.abs(dx) <= Math.abs(dy)) return; // überwiegend senkrecht: Spalte scrollt
      if (dx === 0) return;
      const max = board.scrollWidth - board.clientWidth;
      if (max <= 0) return;
      e.preventDefault();
      board.scrollLeft = Math.max(0, Math.min(max, board.scrollLeft + dx));
    }
    board.addEventListener("wheel", onWheel, { passive: false });
    return () => board.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div ref={boardRef} className={`os-board${dragId != null || colDrag != null ? " is-dragging" : ""}`}>
      <div className="os-board-inner">
        {p.columns.map((col, ci) => {
          const colTasks = sorted(col);
          const isDrop = dragId != null && dropTarget?.col === col.id;
          const rest = colTasks.filter((t) => t.id !== dragId);
          return (
            <section
              key={col.id}
              className={`os-col${isDrop ? " is-drop" : ""}${colDrag === col.id ? " is-col-dragging" : ""}${colDrag != null && colDrop?.before === col.id ? " is-col-drop" : ""}`}
              aria-label={col.name}
              onDragOver={(e) => {
                if (dragId != null) cardOver(e, col);
                else if (colDrag != null) colOver(e, ci);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId != null) dropCard(col);
                else if (colDrag != null) dropColumn();
              }}
            >
              {/* Am Kopf lässt sich die ganze Spalte ziehen */}
              <div
                className="os-col-head"
                draggable={renaming !== col.id}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", `spalte:${col.id}`);
                  const sec = e.currentTarget.closest("section");
                  if (sec) {
                    const r = sec.getBoundingClientRect();
                    e.dataTransfer.setDragImage(sec, e.clientX - r.left, e.clientY - r.top);
                  }
                  setMenuFor(null);
                  setColDrag(col.id);
                }}
                onDragEnd={() => {
                  setColDrag(null);
                  setColDrop(null);
                }}
              >
                <span className="os-col-dot" data-color={colorKey(col.color)} style={colorStyle(col.color)} />
                {renaming === col.id ? (
                  <input
                    className="os-col-name-input"
                    defaultValue={col.name}
                    autoFocus
                    aria-label="Spaltenname"
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v && v !== col.name) p.onRenameColumn(col.id, v);
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : (
                  <h2 onDoubleClick={() => setRenaming(col.id)} title="Ziehen zum Verschieben, Doppelklick zum Umbenennen">{col.name}</h2>
                )}
                <span className="os-col-count">{colTasks.length}</span>
                <button
                  type="button"
                  className="os-mini-btn"
                  aria-label={`Optionen für ${col.name}`}
                  aria-expanded={menuFor === col.id}
                  draggable={false}
                  onClick={() => setMenuFor(menuFor === col.id ? null : col.id)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
                </button>
                {menuFor === col.id && (
                  <div className="os-menu" role="menu" draggable={false} onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }} onMouseLeave={() => setMenuFor(null)}>
                    <button type="button" role="menuitem" onClick={() => { setRenaming(col.id); setMenuFor(null); }}>Umbenennen</button>
                    <span className="os-menu-note">Sortieren nach</span>
                    {COLUMN_SORTS.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        role="menuitemradio"
                        aria-checked={col.sort === s.key}
                        className="os-menu-check"
                        onClick={() => { if (col.sort !== s.key) p.onSortColumn(col.id, s.key); setMenuFor(null); }}
                      >
                        {s.key === "neu" && col.role === "done" ? "Zuletzt erledigt" : s.label}
                        {col.sort === s.key && (
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7" /></svg>
                        )}
                      </button>
                    ))}
                    {/* Am Mac zieht man die Spalte am Kopf. Am Handy geht Ziehen nicht, dort bleiben die beiden Knöpfe */}
                    <span className="os-menu-note is-touch-only">Verschieben</span>
                    <button type="button" role="menuitem" className="is-touch-only" disabled={ci === 0} onClick={() => { placeColumn(col.id, p.columns[ci - 1].id); setMenuFor(null); }}>Nach links</button>
                    <button type="button" role="menuitem" className="is-touch-only" disabled={ci === p.columns.length - 1} onClick={() => { placeColumn(col.id, p.columns[ci + 2]?.id ?? null); setMenuFor(null); }}>Nach rechts</button>
                    <span className="os-menu-note">Farbe</span>
                    <div style={{ padding: "0 8px 8px" }}>
                      <ColorPicker label={`Farbe für ${col.name}`} value={col.color} onChange={(c) => p.onColorColumn(col.id, c)} />
                    </div>
                    {col.role ? (
                      <span className="os-menu-note">Spalte der Automatik, bleibt bestehen</span>
                    ) : (
                      <button type="button" role="menuitem" className="os-danger" onClick={() => { p.onDeleteColumn(col.id); setMenuFor(null); }}>Spalte löschen</button>
                    )}
                  </div>
                )}
              </div>

              {col.role === "night" && <NightStart time={p.nightTime ?? null} count={colTasks.length} stall={p.nightStall ?? null} />}
              {col.role === "claude" && (
                // Hierher gezogene Karten startet Claude sofort auf deinem Mac (src/lib/auftraege.ts)
                <div className="os-night-head">
                  <span className="os-card-meta">Hierher ziehen, dann legt Claude auf deinem Mac sofort los.</span>
                  {p.claudeHint && <span className="os-night-stall" role="status">{p.claudeHint}</span>}
                </div>
              )}

              {/* Karten scrollen in der Spalte. Die Spalte reicht immer bis unten und nimmt überall Karten an */}
              <div className="os-col-body">
                {colTasks.map((t) => (
                  <TaskCard
                    key={t.id}
                    task={t}
                    column={col}
                    areaName={areaOf(t.areaId)?.name}
                    areaColor={areaOf(t.areaId)?.color}
                    projectTitle={projectOf(t.projectId)?.title}
                    projectColor={projectOf(t.projectId)?.color}
                    today={p.today}
                    dragging={dragId === t.id}
                    dropBefore={isDrop && dropTarget?.before === t.id}
                    dropAfter={isDrop && dropTarget?.before == null && rest.at(-1)?.id === t.id}
                    onOpen={() => p.onOpen(t.id)}
                    onToggleDone={() => toggleDone(t)}
                    onQuickMenu={(anchor) => setQuick({ id: t.id, anchor })}
                    draggable={!coarse}
                    onDragStart={(e) => {
                      e.stopPropagation();
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", String(t.id));
                      setMenuFor(null);
                      setDragId(t.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDropTarget(null);
                    }}
                  />
                ))}
              </div>

              {adding === col.id ? (
                <form
                  className="os-col-add"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const title = draft.trim();
                    if (title) p.onCreate(col.id, title, draftPick);
                    setDraft("");
                    setDraftPick({ projectId: null, areaId: null }); // gilt nur für diese Karte (23.11.2026)
                  }}
                >
                  <label htmlFor={`add-${col.id}`} className="sr-only">Neue Task in {col.name}</label>
                  <TitleInput
                    id={`add-${col.id}`}
                    className="os-add-input"
                    autoFocus
                    autoComplete="off"
                    autoCapitalize="sentences"
                    enterKeyHint="go"
                    placeholder="Titel, # Projekt, / Bereich"
                    value={draft}
                    onValueChange={setDraft}
                    projects={p.projects}
                    areas={p.areas}
                    projectId={draftPick.projectId}
                    areaId={draftPick.areaId}
                    showPicked
                    onPick={(x) => setDraftPick((cur) => ({ ...cur, ...x }))}
                    onBlur={() => {
                      if (!draft.trim()) setAdding(null);
                    }}
                    onKeyDown={(e) => e.key === "Escape" && setAdding(null)}
                  />
                </form>
              ) : (
                <button type="button" className="os-add-btn os-col-add" onClick={() => { setAdding(col.id); setDraft(""); setDraftPick({ projectId: null, areaId: null }); }}>
                  + Hinzufügen
                </button>
              )}
            </section>
          );
        })}

        <div
          className={`os-col-new${colDrag != null && colDrop?.before === null ? " is-col-drop" : ""}`}
          onDragOver={(e) => {
            if (colDrag == null) return;
            e.preventDefault();
            if (colDrop?.before !== null) setColDrop({ before: null });
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (colDrag != null) dropColumn();
          }}
        >
          {newCol === null ? (
            <button type="button" className="os-add-btn" style={{ height: 52 }} onClick={() => setNewCol("")}>+ Spalte</button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newCol.trim()) p.onAddColumn(newCol.trim());
                setNewCol(null);
              }}
            >
              <label htmlFor="new-col" className="sr-only">Name der neuen Spalte</label>
              <input
                id="new-col"
                className="os-add-input"
                autoFocus
                placeholder="Name der Spalte"
                value={newCol}
                onChange={(e) => setNewCol(e.target.value)}
                onBlur={() => !newCol.trim() && setNewCol(null)}
              />
            </form>
          )}
        </div>
      </div>
      {quickTask && (
        <CardQuickMenu
          task={quickTask}
          columns={p.columns}
          anchor={quick!.anchor}
          today={p.today}
          onClose={closeQuick}
          onOpen={() => p.onOpen(quickTask.id)}
          onToggleDone={() => toggleDone(quickTask)}
          onMoveTo={(id) => {
            const target = p.columns.find((c) => c.id === id);
            if (target) moveTo(quickTask, target);
          }}
          onPatch={(patch) => p.onPatch(quickTask.id, patch)}
          onDelete={() => p.onDelete(quickTask.id)}
        />
      )}
    </div>
  );
}

// Kopf der Spalte „Nachtschicht“: wann sie startet, und sofort starten (z. B. vor dem Schlafengehen)
function NightStart({ time, count, stall }: { time: string | null; count: number; stall: string | null }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | string>("idle");
  return (
    <div className="os-night-head">
      <span className="os-card-meta">
        {state === "done" ? "Gestartet. Dein Mac fängt in den nächsten 5 Minuten an." : time ? `Startet automatisch um ${time}` : "Automatischer Start ist aus"}
      </span>
      {state !== "done" && (
        <button
          type="button"
          className="os-btn os-timer-btn os-night-btn"
          disabled={count === 0 || state === "busy"}
          onClick={async () => {
            setState("busy");
            const r = await startNightNow();
            setState(r.ok ? "done" : r.error);
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
          Jetzt starten
        </button>
      )}
      {state !== "idle" && state !== "busy" && state !== "done" && <span className="os-error">{state}</span>}
      {stall && count > 0 && state !== "done" && (
        <span className="os-night-stall" role="status">
          {stall}
        </span>
      )}
    </div>
  );
}
