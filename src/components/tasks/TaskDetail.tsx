"use client";

import { useEffect, useRef, useState } from "react";
import type { TaskPatch } from "@/app/(app)/actions";
import { deleteTasksOffline, updateTaskOffline } from "@/lib/offline/actions";
import { pending } from "@/lib/offline/queue";
import type { Area, ChecklistItem, Column, ProjectRef, Task } from "@/lib/types";
import { OWNER_LABEL, PRIORITY_LABEL } from "@/lib/types";
import type { VideoRef } from "@/lib/youtube-shared";
import { TaskTimerControl } from "../fokus/timer";
import { BlockEditor } from "../notizen/BlockEditor";
import { PROFIL } from "@/profil";

type Props = {
  task: Task;
  columns: Column[];
  areas: Area[];
  projects: ProjectRef[];
  videos?: VideoRef[];
  onChange: (task: Task) => void;
  onDelete: (id: number) => void;
  onClose: () => void;
};

// Detailansicht einer Task wie in Notion: Eigenschaften links beschriftet, sofort gespeichert.
export function TaskDetail({ task, columns, areas, projects, videos, onChange, onDelete, onClose }: Props) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [sessionUrl, setSessionUrl] = useState(task.sessionUrl);
  const [newItem, setNewItem] = useState("");
  const [status, setStatus] = useState<string>("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingNotes = useRef<string | null>(null);
  // Aufrufer übergeben onClose inline. Hinge der Effekt daran, liefe er nach jedem Speichern neu
  // und holte den Fokus aufs Panel zurück: Cursor weg, am Handy klappt die Tastatur zu.
  const onCloseRef = useRef(onClose);
  const saveRef = useRef(save);
  useEffect(() => {
    onCloseRef.current = onClose;
    saveRef.current = save;
  });

  // Beim Wechsel auf eine andere Task setzt der Aufrufer key={task.id}, dann startet alles frisch.
  // Kein Autofokus auf den Titel: am Handy öffnet das die Tastatur und verschiebt die Seite.
  // Der Fokus geht einmal beim Öffnen auf das Panel selbst, damit Tastatur und Screenreader im Dialog landen.
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
    document.documentElement.classList.add("os-lock");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("os-lock");
      // Schnell geschlossen: noch nicht gespeicherte Notizen nicht verlieren
      if (notesTimer.current) clearTimeout(notesTimer.current);
      if (pendingNotes.current !== null) void saveRef.current({ notes: pendingNotes.current });
    };
  }, []);

  async function save(patch: TaskPatch) {
    setStatus("Speichert …");
    try {
      const updated = await updateTaskOffline(task, patch);
      onChange(updated);
      setStatus(pending().length ? "Auf dem Gerät gespeichert, wird abgeglichen" : "Gespeichert");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Nicht gespeichert");
    }
  }

  function saveNotesSoon(value: string) {
    setNotes(value);
    if (notesTimer.current) clearTimeout(notesTimer.current);
    pendingNotes.current = value;
    notesTimer.current = setTimeout(flushNotes, 700);
  }

  function flushNotes() {
    if (notesTimer.current) clearTimeout(notesTimer.current);
    notesTimer.current = null;
    const value = pendingNotes.current;
    if (value === null) return;
    pendingNotes.current = null;
    void save({ notes: value });
  }

  function setChecklist(items: ChecklistItem[]) {
    onChange({ ...task, checklist: items });
    save({ checklist: items });
  }

  const doneCount = task.checklist.filter((i) => i.done).length;

  return (
    <>
      <div className="os-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside ref={panelRef} tabIndex={-1} className="os-drawer" role="dialog" aria-modal="true" aria-label={`Task: ${task.title}`}>
        <div className="os-drawer-head">
          <label htmlFor="task-title" className="sr-only">Titel</label>
          <textarea
            id="task-title"
            className="os-title-input"
            rows={2}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title !== task.title && save({ title })}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                (e.target as HTMLTextAreaElement).blur();
              }
            }}
          />
          <button type="button" className="os-mini-btn" onClick={onClose} aria-label="Schließen">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        <div className="os-props">
          <label htmlFor="p-col">Status</label>
          <select id="p-col" className="os-prop-input" value={task.columnId} onChange={(e) => save({ columnId: Number(e.target.value) })}>
            {columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

          <label htmlFor="p-area">Bereich</label>
          <select id="p-area" className="os-prop-input" value={task.areaId ?? ""} onChange={(e) => save({ areaId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Kein Bereich</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>

          <label htmlFor="p-project">Projekt</label>
          <select id="p-project" className="os-prop-input" value={task.projectId ?? ""} onChange={(e) => save({ projectId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Kein Projekt</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>

          {videos && (videos.length > 0 || task.videoId) && (
            <>
              <label htmlFor="p-video">Video</label>
              <select id="p-video" className="os-prop-input" value={task.videoId ?? ""} onChange={(e) => save({ videoId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Kein Video</option>
                {videos.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            </>
          )}

          <label htmlFor="p-due">Fällig</label>
          <input id="p-due" type="date" className="os-prop-input" value={task.dueDate ?? ""} onChange={(e) => save({ dueDate: e.target.value || null })} />

          <label htmlFor="p-prio">Priorität</label>
          <select id="p-prio" className="os-prop-input" value={task.priority} onChange={(e) => save({ priority: Number(e.target.value) })}>
            {PRIORITY_LABEL.map((l, i) => <option key={l} value={i}>{l}</option>)}
          </select>

          <label htmlFor="p-owner">Verantwortlich</label>
          <select id="p-owner" className="os-prop-input" value={task.owner} onChange={(e) => save({ owner: e.target.value as Task["owner"] })}>
            {(Object.keys(OWNER_LABEL) as Task["owner"][]).map((o) => <option key={o} value={o}>{OWNER_LABEL[o]}</option>)}
          </select>

          <label htmlFor="p-session">Claude-Session</label>
          <div style={{ display: "flex", gap: 8, alignItems: "center", minWidth: 0 }}>
            <input
              id="p-session"
              className="os-prop-input"
              placeholder="Link zur Session"
              value={sessionUrl}
              onChange={(e) => setSessionUrl(e.target.value)}
              onBlur={() => sessionUrl !== task.sessionUrl && save({ sessionUrl })}
            />
            {task.sessionUrl && (
              <a className="os-next-btn" href={task.sessionUrl}>Öffnen</a>
            )}
          </div>

          {task.mailUrl && (
            <>
              <span className="os-prop-label">E-Mail</span>
              <div style={{ display: "flex", gap: 8, alignItems: "center", minWidth: 0 }}>
                <a className="os-next-btn" href={task.mailUrl} target="_blank" rel="noreferrer">In Gmail öffnen</a>
                <span className="os-card-meta">Abhaken archiviert nichts, die Mail bleibt in Gmail</span>
              </div>
            </>
          )}
        </div>

        {task.stand && (
          <section className="os-stand-box" aria-labelledby="stand-title">
            <h3 id="stand-title" className="os-section-title">
              Stand von Claude
              {task.standAt && (
                <span className="os-card-meta">
                  {new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: PROFIL.zeitzone }).format(new Date(task.standAt))}
                </span>
              )}
            </h3>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{task.stand}</p>
            {task.sessionUrl && <a className="os-btn os-btn-roomy" href={task.sessionUrl}>In der Claude-App öffnen</a>}
          </section>
        )}

        <section style={{ display: "flex", flexDirection: "column", gap: 8 }} aria-labelledby="cl-title">
          <h3 id="cl-title" className="os-section-title">
            Checkliste
            {task.checklist.length > 0 && <span className="os-card-meta">{doneCount} von {task.checklist.length}</span>}
          </h3>
          {task.checklist.length > 0 && (
            <div className="os-progress" aria-hidden="true"><span style={{ width: `${(doneCount / task.checklist.length) * 100}%` }} /></div>
          )}
          {task.checklist.map((item) => (
            <div key={item.id} className="os-check-row">
              <input
                type="checkbox"
                checked={item.done}
                aria-label={`Erledigt: ${item.text}`}
                onChange={() => setChecklist(task.checklist.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)))}
              />
              <input
                className={`os-prop-input${item.done ? " is-done" : ""}`}
                defaultValue={item.text}
                aria-label="Punkt"
                onBlur={(e) => {
                  const text = e.target.value.trim();
                  if (text !== item.text) setChecklist(task.checklist.map((i) => (i.id === item.id ? { ...i, text } : i)).filter((i) => i.text));
                }}
              />
              <button type="button" className="os-mini-btn" aria-label={`Punkt löschen: ${item.text}`} onClick={() => setChecklist(task.checklist.filter((i) => i.id !== item.id))}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const text = newItem.trim();
              if (!text) return;
              setChecklist([...task.checklist, { id: crypto.randomUUID(), text, done: false }]);
              setNewItem("");
            }}
          >
            <label htmlFor="cl-new" className="sr-only">Neuer Punkt</label>
            <input id="cl-new" className="os-add-input" placeholder="+ Punkt hinzufügen, Enter zum Speichern" value={newItem} onChange={(e) => setNewItem(e.target.value)} />
          </form>
        </section>

        <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h3 className="os-section-title">Notizen</h3>
          {/* Gleicher Editor wie bei Notizen: Listen, Tab zum Einrücken, Cmd+B fett, Cmd+I kursiv */}
          <div className="os-notes os-notes-rich" onBlur={flushNotes}>
            <BlockEditor key={task.id} initial={notes} onChange={saveNotesSoon} label="Notizen zur Aufgabe" tools={false} placeholder="Gedanken, Links, nächste Schritte …" />
          </div>
        </section>

        <section style={{ display: "flex", flexDirection: "column", gap: 8 }} aria-labelledby="time-title">
          <h3 id="time-title" className="os-section-title">Zeit</h3>
          <TaskTimerControl taskId={task.id} base={task.focusSeconds} startedAt={task.focusSince} />
        </section>

        <div style={{ marginTop: "auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <span className="os-saved" role="status">{status}</span>
          {confirmDelete ? (
            <span style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="os-btn"
                onClick={async () => {
                  await deleteTasksOffline([task.id]);
                  onDelete(task.id);
                }}
              >
                Endgültig löschen
              </button>
              <button type="button" className="os-btn is-ghost" onClick={() => setConfirmDelete(false)}>Abbrechen</button>
            </span>
          ) : (
            <button type="button" className="os-btn is-ghost os-danger" onClick={() => setConfirmDelete(true)}>Task löschen</button>
          )}
        </div>
      </aside>
    </>
  );
}
