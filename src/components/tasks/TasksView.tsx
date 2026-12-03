"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createColumn, deleteColumn, readBoard, readTasks, updateColumn, type TaskPatch } from "@/app/(app)/actions";
import { jobPending } from "@/lib/auftraege-shared";
import { bulkUpdateTasksOffline, createTaskOffline, deleteTasksOffline, draftTask, updateTaskOffline } from "@/lib/offline/actions";
import { isTemp, overlayTasks } from "@/lib/offline/queue";
import type { LiveDetail } from "../LiveSync";
import { useOfflineTasks } from "@/lib/offline/use-offline-tasks";
import { sortColumn } from "@/lib/board-sort";
import { colorKey, colorStyle } from "@/lib/farben";
import type { Area, Column, ProjectRef, Task } from "@/lib/types";
import type { VideoRef } from "@/lib/youtube-shared";
import { KanbanView } from "./KanbanView";
import { QuickAdd } from "./QuickAdd";
import { TableView } from "./TableView";
import { TaskDetail } from "./TaskDetail";
import { nextDay, useNextDayKey } from "./useNextDayKey";
import { ViewSwitch } from "./ViewSwitch";

type View = "kanban" | "tabelle";
type OwnerFilter = "alle" | "ich" | "claude";

type Props = {
  initialColumns: Column[];
  initialTasks: Task[];
  areas: Area[];
  projects: ProjectRef[];
  videos?: VideoRef[];
  initialView: View;
  initialTaskId: number | null;
  today: string;
  nightTime?: string | null;
  nightStall?: string | null;
  claudeHint?: string | null;
};

function setUrl(params: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(params)) {
    if (v === null) url.searchParams.delete(k);
    else url.searchParams.set(k, v);
  }
  window.history.replaceState(null, "", url.pathname + (url.search ? url.search : ""));
}

export function TasksView(props: Props) {
  const [columns, setColumns] = useState(props.initialColumns);
  const [tasks, setTasks] = useState(props.initialTasks);
  const [view, setView] = useState<View>(props.initialView);
  const [owner, setOwner] = useState<OwnerFilter>("alle");
  const [areaId, setAreaId] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<number | null>(props.initialTaskId);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Suche und Filter versteckt wie in Notion: nur Symbole oben, die Leiste erscheint erst, wenn ein Filter greift
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  const area = props.areas.find((a) => a.id === areaId) ?? null;
  const filterCount = (owner !== "alle" ? 1 : 0) + (area ? 1 : 0);
  useEffect(() => {
    if (!filterOpen) return;
    const outside = (e: PointerEvent) => {
      if (!filterRef.current?.contains(e.target as Node)) setFilterOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setFilterOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [filterOpen]);
  useOfflineTasks(setTasks, props.initialColumns);

  // Echtzeit (Karte 99): Board neu holen beim Öffnen (die Seite kann aus dem Speicher kommen) und nach jeder Live-Meldung.
  // Laufen gerade eigene Änderungen, wartet der Abgleich, bis sie durch sind, sonst springen Karten kurz zurück.
  const inFlight = useRef(0);
  const dirty = useRef(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sync = useCallback(async () => {
    if (inFlight.current > 0) {
      dirty.current = true;
      return;
    }
    dirty.current = false;
    const fresh = await readBoard().catch(() => null);
    if (!fresh || inFlight.current > 0 || dirty.current) {
      if (fresh) dirty.current = true;
      return;
    }
    const inbox = fresh.columns.find((c) => c.role === "inbox")?.id ?? fresh.columns[0]?.id ?? 0;
    const byRole = (done: boolean) => fresh.columns.find((c) => c.role === (done ? "done" : "today"))?.id ?? null;
    setColumns(fresh.columns);
    setTasks((cur) => [
      // wartende Offline-Änderungen und Karten, die gerade angelegt werden, bleiben obendrauf
      ...overlayTasks(fresh.tasks, (id, input) => draftTask(id, input, inbox), byRole),
      ...cur.filter((t) => t.id < 0 && !isTemp(t.id)),
    ]);
  }, []);
  const scheduleSync = useCallback(
    (ms = 200) => {
      if (syncTimer.current) clearTimeout(syncTimer.current);
      syncTimer.current = setTimeout(() => void sync(), ms);
    },
    [sync],
  );
  async function track<T>(fn: () => Promise<T>): Promise<T> {
    inFlight.current++;
    try {
      return await fn();
    } finally {
      inFlight.current--;
      if (inFlight.current === 0 && dirty.current) scheduleSync(150);
    }
  }
  useEffect(() => {
    scheduleSync(0);
    const onLive = (e: Event) => {
      const d = (e as CustomEvent<LiveDetail>).detail;
      if (!d.tables.some((t) => t === "tasks" || t === "board_columns")) return;
      if (d.tables.every((t) => t === "tasks" || t === "board_columns")) d.handled = true; // Projekte und Bereiche: Seite frischt auf
      scheduleSync();
    };
    window.addEventListener("os:live", onLive);
    return () => {
      window.removeEventListener("os:live", onLive);
      if (syncTimer.current) clearTimeout(syncTimer.current);
    };
  }, [scheduleSync]);

  const roleOf = (colId: number) => columns.find((c) => c.id === colId)?.role ?? null;
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return tasks
      .filter((t) => owner === "alle" || t.owner === owner)
      .filter((t) => areaId === null || t.areaId === areaId)
      .filter((t) => !needle || t.title.toLowerCase().includes(needle) || t.notes.toLowerCase().includes(needle))
      .sort((a, b) => a.position - b.position);
  }, [tasks, owner, areaId, q]);

  const open = tasks.filter((t) => roleOf(t.columnId) !== "done");
  const summary = `${open.length} offen · ${open.filter((t) => roleOf(t.columnId) === "claude").length} bei Claude · ${open.filter((t) => roleOf(t.columnId) === "review").length} warten auf dich`;

  // Arbeitet Claude gerade an Karten aus „Bei Claude“ (oder wartet darauf), alle 15 Sekunden ihren Stand holen,
  // damit „läuft“ und „Freigabe nötig“ ohne Neuladen erscheinen
  const pendingIds = tasks.filter((t) => jobPending(t.stand)).map((t) => t.id).join(",");
  useEffect(() => {
    if (!pendingIds) return;
    const ids = pendingIds.split(",").map(Number);
    const tick = async () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      const fresh = await readTasks(ids).catch(() => null);
      if (!fresh) return;
      const byId = new Map(fresh.map((t) => [t.id, t]));
      setTasks((all) => all.map((x) => byId.get(x.id) ?? x));
    };
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, [pendingIds]);

  const replace = (t: Task) => setTasks((all) => all.map((x) => (x.id === t.id ? t : x)));
  const fail = (err: unknown) => setError(err instanceof Error ? err.message : "Das hat nicht geklappt.");

  // Karte wird gerade angelegt (vorläufige Nummer, noch nicht beim Server): kurz nicht bearbeitbar
  const creating = (id: number) => id < 0 && !isTemp(id);

  async function move(id: number, columnId: number, position: number) {
    const before = tasks;
    const current = tasks.find((t) => t.id === id);
    if (!current || creating(id)) return;
    // wie updateTask auf dem Server: in „Erledigt“ mit Zeitpunkt, sonst ohne (wichtig für „Neueste zuerst“)
    const completedAt = roleOf(columnId) === "done" ? (current.completedAt ?? new Date().toISOString()) : null;
    setTasks((all) => all.map((t) => (t.id === id ? { ...t, columnId, position, completedAt } : t)));
    try {
      replace(await track(() => updateTaskOffline(current, { columnId, position })));
    } catch (err) {
      setTasks(before);
      fail(err);
    }
  }

  // Neue Karte erscheint sofort (Karte 99), die Antwort vom Server ersetzt sie danach still
  const localId = useRef(0);
  function create(columnId: number | null, title: string, extra: Partial<Task> = {}): Promise<void> {
    const inbox = columns.find((c) => c.role === "inbox")?.id ?? columns[0]?.id ?? 0;
    const input = { title, columnId, areaId: extra.areaId, projectId: extra.projectId, dueDate: extra.dueDate, priority: extra.priority };
    const tmp = --localId.current;
    const draft = draftTask(tmp, input, columnId ?? inbox);
    const target = columns.find((c) => c.id === draft.columnId);
    const peers = tasks.filter((t) => t.columnId === draft.columnId);
    // ans Ende der Spalte (wie der Server), in „Erledigt“ und bei „Neueste zuerst“ nach oben
    draft.position = target?.role === "done" || target?.sort === "neu" ? Math.min(0, ...peers.map((t) => t.position)) - 1 : Math.max(0, ...peers.map((t) => t.position)) + 1;
    setTasks((all) => [...all, draft]);
    void track(() => createTaskOffline(input, inbox))
      .then((t) => setTasks((all) => all.map((x) => (x.id === tmp ? t : x))))
      .catch((err) => {
        setTasks((all) => all.filter((x) => x.id !== tmp));
        fail(err);
      });
    return Promise.resolve();
  }

  async function bulk(ids: number[], patch: TaskPatch) {
    try {
      const updated = await track(() => bulkUpdateTasksOffline(tasks.filter((t) => ids.includes(t.id) && !creating(t.id)), patch));
      setTasks((all) => all.map((t) => updated.find((u) => u.id === t.id) ?? t));
    } catch (err) {
      fail(err);
    }
  }

  async function patchOne(id: number, patch: TaskPatch) {
    const current = tasks.find((t) => t.id === id);
    if (!current || creating(id)) return;
    setTasks((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    try {
      replace(await track(() => updateTaskOffline(current, patch)));
    } catch (err) {
      setTasks((all) => all.map((t) => (t.id === id ? current : t)));
      fail(err);
    }
  }

  // Cmd+D über einer Karte: einen Tag weiter (wie in „Planen“)
  useNextDayKey((id) => {
    const t = tasks.find((x) => x.id === id);
    if (t) void patchOne(id, { dueDate: nextDay(t.dueDate, props.today) });
  });

  function openTask(id: number | null) {
    if (id !== null && creating(id)) return;
    setOpenId(id);
    // Ansicht mitschreiben: /tasks ohne Angabe wäre „Planen“
    setUrl({ task: id ? String(id) : null, ansicht: view });
  }

  const opened = tasks.find((t) => t.id === openId) ?? null;

  return (
    <>
      <header className="os-header">
        <div>
          <div className="os-kicker">{summary}</div>
          <h1 className="os-title">Tasks</h1>
        </div>
        <div className="os-header-tools">
          {searchOpen || q ? (
            <label className="os-search os-search-compact">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <span className="sr-only">Tasks durchsuchen</span>
              <input
                type="search"
                placeholder="Task suchen"
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onBlur={() => !q.trim() && setSearchOpen(false)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setQ("");
                    setSearchOpen(false);
                  }
                }}
              />
            </label>
          ) : (
            <button type="button" className="os-tool-btn" aria-label="Tasks durchsuchen" title="Suchen" onClick={() => setSearchOpen(true)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            </button>
          )}
          <div className="os-filter-wrap" ref={filterRef}>
            <button
              type="button"
              className={`os-tool-btn${filterCount > 0 ? " is-on" : ""}`}
              aria-label={filterCount > 0 ? `Filter, ${filterCount} aktiv` : "Filter"}
              title="Filter"
              aria-expanded={filterOpen}
              onClick={() => setFilterOpen((o) => !o)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
              {filterCount > 0 && <span className="os-tool-count">{filterCount}</span>}
            </button>
            {filterOpen && (
              <div className="os-menu os-filter-menu" role="group" aria-label="Filter">
                <span className="os-menu-note">Wer</span>
                <div className="os-filter-owner" role="group" aria-label="Wer">
                  {(["alle", "ich", "claude"] as OwnerFilter[]).map((o) => (
                    <button key={o} type="button" aria-pressed={owner === o} onClick={() => setOwner(o)}>
                      {o === "alle" ? "Alle" : o === "ich" ? "Meine" : "Claude"}
                    </button>
                  ))}
                </div>
                <span className="os-menu-note">Bereich</span>
                <button type="button" role="menuitemradio" aria-checked={areaId === null} className="os-menu-check" onClick={() => setAreaId(null)}>
                  Alle Bereiche
                  {areaId === null && <Check />}
                </button>
                {props.areas.map((a) => (
                  <button key={a.id} type="button" role="menuitemradio" aria-checked={areaId === a.id} className="os-menu-check" onClick={() => setAreaId(a.id)}>
                    <span className="os-menu-label">
                      <span className="os-col-dot" data-color={colorKey(a.color)} style={colorStyle(a.color)} />
                      {a.name}
                    </span>
                    {areaId === a.id && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <ViewSwitch
            view={view}
            onPick={(v) => {
              setView(v);
              setUrl({ ansicht: v });
            }}
          />
          <button type="button" className="os-btn" onClick={() => setAdding(true)} aria-label="Neue Task">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            <span className="os-hide-xs">Neue Task</span>
          </button>
        </div>
      </header>

      {/* Aktive Filter als kleine Leiste, ein Klick nimmt sie weg */}
      {filterCount > 0 && (
        <div className="os-filter-row" role="group" aria-label="Aktive Filter">
          {owner !== "alle" && (
            <button type="button" className="os-filter-pill" onClick={() => setOwner("alle")} aria-label={`Filter ${owner === "ich" ? "Meine" : "Claude"} entfernen`}>
              {owner === "ich" ? "Meine" : "Claude"}
              <Cross />
            </button>
          )}
          {area && (
            <button type="button" className="os-filter-pill" onClick={() => setAreaId(null)} aria-label={`Filter Bereich ${area.name} entfernen`}>
              <span className="os-col-dot" data-color={colorKey(area.color)} style={colorStyle(area.color)} />
              {area.name}
              <Cross />
            </button>
          )}
          <button type="button" className="os-filter-clear" onClick={() => { setOwner("alle"); setAreaId(null); }}>
            Zurücksetzen
          </button>
        </div>
      )}

      {error && (
        <p className="os-error" role="alert" style={{ margin: "0 8px" }}>
          {error}{" "}
          <button type="button" className="os-mini-btn" style={{ width: "auto", padding: "0 8px" }} onClick={() => setError(null)}>OK</button>
        </p>
      )}

      {view === "kanban" ? (
        <KanbanView
          columns={columns}
          tasks={visible}
          areas={props.areas}
          projects={props.projects}
          today={props.today}
          nightTime={props.nightTime}
          nightStall={props.nightStall}
          claudeHint={props.claudeHint}
          onOpen={openTask}
          onMove={move}
          onPatch={patchOne}
          onDelete={async (id) => {
            if (creating(id)) return;
            const before = tasks;
            setTasks((all) => all.filter((t) => t.id !== id));
            try {
              await track(() => deleteTasksOffline([id]));
            } catch (err) {
              setTasks(before);
              fail(err);
            }
          }}
          onCreate={(colId, title, extra) => void create(colId, title, { areaId: extra.areaId ?? null, projectId: extra.projectId ?? null })}
          onColorColumn={async (id, color) => {
            setColumns((cs) => cs.map((x) => (x.id === id ? { ...x, color } : x)));
            try {
              await updateColumn(id, { color });
            } catch (err) {
              fail(err);
            }
          }}
          onRenameColumn={async (id, name) => {
            try {
              const c = await updateColumn(id, { name });
              setColumns((cs) => cs.map((x) => (x.id === id ? c : x)));
            } catch (err) {
              fail(err);
            }
          }}
          onMoveColumn={async (id, position) => {
            const before = columns;
            setColumns((cs) => cs.map((x) => (x.id === id ? { ...x, position } : x)).sort((a, b) => a.position - b.position));
            try {
              await updateColumn(id, { position });
            } catch (err) {
              setColumns(before);
              fail(err);
            }
          }}
          onSortColumn={async (id, sort) => {
            const col = columns.find((c) => c.id === id);
            if (!col) return;
            const before = { columns, tasks };
            setColumns((cs) => cs.map((x) => (x.id === id ? { ...x, sort } : x)));
            // Wechsel auf „Eigene Reihenfolge“: die Karten bleiben stehen, wie sie gerade sortiert sind (gleich in updateColumn)
            if (sort === "manuell" && col.sort !== "manuell") {
              const order = sortColumn(tasks.filter((t) => t.columnId === id), col.sort);
              const pos = new Map(order.map((t, i) => [t.id, i + 1]));
              setTasks((all) => all.map((t) => (pos.has(t.id) ? { ...t, position: pos.get(t.id)! } : t)));
            }
            try {
              await updateColumn(id, { sort });
            } catch (err) {
              setColumns(before.columns);
              setTasks(before.tasks);
              fail(err);
            }
          }}
          onDeleteColumn={async (id) => {
            try {
              await deleteColumn(id);
              setColumns((cs) => cs.filter((c) => c.id !== id));
            } catch (err) {
              fail(err);
            }
          }}
          onAddColumn={async (name) => {
            try {
              const c = await createColumn(name);
              setColumns((cs) => [...cs, c]);
            } catch (err) {
              fail(err);
            }
          }}
        />
      ) : (
        <TableView
          columns={columns}
          tasks={visible}
          areas={props.areas}
          projects={props.projects}
          today={props.today}
          onOpen={openTask}
          onBulk={bulk}
          onBulkDelete={async (ids) => {
            try {
              await track(() => deleteTasksOffline(ids));
              setTasks((all) => all.filter((t) => !ids.includes(t.id)));
            } catch (err) {
              fail(err);
            }
          }}
        />
      )}

      {opened && (
        <TaskDetail
          key={opened.id}
          task={opened}
          columns={columns}
          areas={props.areas}
          projects={props.projects}
          videos={props.videos}
          onChange={replace}
          onDelete={(id) => {
            setTasks((all) => all.filter((t) => t.id !== id));
            openTask(null);
          }}
          onClose={() => openTask(null)}
        />
      )}

      {adding && (
        <QuickAdd
          areas={props.areas}
          projects={props.projects}
          defaults={{ areaId }}
          today={props.today}
          onSubmit={(v) => create(null, v.title, v)}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}

function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7" /></svg>
  );
}

function Cross() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
  );
}
