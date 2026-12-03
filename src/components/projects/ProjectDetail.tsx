"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useState } from "react";
import type { ProjectInput } from "@/app/(app)/actions";
import { createTaskOffline, deleteProjectOffline, updateProjectOffline, updateTaskOffline } from "@/lib/offline/actions";
import { pendingProjectPatch } from "@/lib/offline/overlays";
import { pending } from "@/lib/offline/queue";
import { useOfflineTasks } from "@/lib/offline/use-offline-tasks";
import { formatDue } from "@/lib/format";
import type { Area, Column, Project, ProjectRef, Task } from "@/lib/types";
import { STATUS_LABEL } from "@/lib/types";
import { ColorPicker } from "../ColorPicker";
import { TaskDetail } from "../tasks/TaskDetail";
import { progressOf } from "./ProjectsView";
import { ProjectCover } from "./ProjectCover";

type Props = {
  project: Project;
  tasks: Task[];
  columns: Column[];
  areas: Area[];
  projects: ProjectRef[];
  today: string;
};

export function ProjectDetail(props: Props) {
  const router = useRouter();
  const [project, setProject] = useState(props.project);
  // Seite aus dem Cache: offline geänderte Projektdaten gleich zeigen
  useLayoutEffect(() => {
    const patch = pendingProjectPatch(props.project.id);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (patch) setProject((p) => ({ ...p, ...patch }) as typeof p);
  }, [props.project.id]);
  const [tasks, setTasks] = useState(props.tasks);
  useOfflineTasks(setTasks, props.columns, (t) => t.projectId === props.project.id);
  const [title, setTitle] = useState(project.title);
  const [description, setDescription] = useState(project.description);
  const [draft, setDraft] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [status, setStatus] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const doneCol = props.columns.find((c) => c.role === "done");
  // Neue und wieder geöffnete Tasks landen in der Inbox
  const inboxCol = props.columns.find((c) => c.role === "inbox") ?? props.columns[0];
  const isDone = (t: Task) => t.columnId === doneCol?.id;
  const done = tasks.filter(isDone).length;
  const pct = progressOf({ done, total: tasks.length });

  async function save(patch: ProjectInput) {
    setStatus("Speichert …");
    try {
      const p = await updateProjectOffline(project, patch);
      setProject(p);
      setStatus(pending().length ? "Auf dem Gerät gespeichert, wird abgeglichen" : "Gespeichert");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Nicht gespeichert");
    }
  }

  const open = tasks.filter((t) => !isDone(t)).sort((a, b) => b.priority - a.priority || (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9"));
  const finished = tasks.filter(isDone);
  const opened = tasks.find((t) => t.id === openId) ?? null;
  const colName = (id: number) => props.columns.find((c) => c.id === id)?.name ?? "";

  return (
    <>
      <header className="os-header">
        <div style={{ flex: "1 1 420px", minWidth: 0 }}>
          <div className="os-kicker"><Link href="/projekte">Projekte</Link> · {STATUS_LABEL[project.status]}</div>
          <label htmlFor="pr-title" className="sr-only">Projektname</label>
          <input
            id="pr-title"
            className="os-title os-title-input"
            style={{ fontSize: "clamp(32px, 4.5vw, 48px)", width: "100%" }}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => title.trim() && title !== project.title && save({ title })}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
        </div>
      </header>

      <div className="os-row">
        <section className="os-card" style={{ flex: "2 1 420px" }} aria-labelledby="pr-tasks">
          <div className="os-card-head">
            <h2 id="pr-tasks" className="os-card-title">Tasks</h2>
            <span className="os-card-meta">{open.length} offen · {done} erledigt</span>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const t = draft.trim();
              if (!t) return;
              setDraft("");
              try {
                const created = await createTaskOffline({ title: t, projectId: project.id, areaId: project.areaId, columnId: inboxCol?.id }, inboxCol?.id ?? 0);
                setTasks((all) => [...all, created]);
              } catch (err) {
                setStatus(err instanceof Error ? err.message : "Nicht gespeichert");
              }
            }}
          >
            <label htmlFor="pr-add" className="sr-only">Neue Task in diesem Projekt</label>
            <input id="pr-add" className="os-add-input" placeholder="+ Task zu diesem Projekt, Enter zum Anlegen" value={draft} onChange={(e) => setDraft(e.target.value)} />
          </form>
          <ul className="os-list">
            {[...open, ...finished].map((t) => (
              <li key={t.id}>
                <div className={`os-list-item${isDone(t) ? " is-done" : ""}`}>
                  <input
                    type="checkbox"
                    style={{ width: 18, height: 18, accentColor: "var(--ink)" }}
                    checked={isDone(t)}
                    aria-label={`Erledigt: ${t.title}`}
                    onChange={async () => {
                      const target = isDone(t) ? inboxCol : doneCol;
                      if (!target) return;
                      const updated = await updateTaskOffline(t, { columnId: target.id });
                      setTasks((all) => all.map((x) => (x.id === t.id ? updated : x)));
                    }}
                  />
                  <button type="button" className="grow" style={{ border: 0, background: "transparent", color: "inherit", font: "inherit", textAlign: "left", padding: "12px 0", cursor: "pointer" }} onClick={() => setOpenId(t.id)}>
                    {t.title}
                  </button>
                  {t.dueDate && <span className="os-tag">{formatDue(t.dueDate, props.today)}</span>}
                  <span className="os-card-meta">{colName(t.columnId)}</span>
                </div>
              </li>
            ))}
          </ul>
          {tasks.length === 0 && <div className="os-empty"><strong>Noch keine Tasks</strong><span>Tipp oben eine ein oder verbinde bestehende Tasks über ihre Detailansicht.</span></div>}
        </section>

        <section className="os-card" style={{ flex: "1 1 300px" }} aria-labelledby="pr-props">
          <ProjectCover projectId={project.id} cover={props.project.cover ?? null} color={project.color} />
          <h2 id="pr-props" className="os-card-title">Fortschritt</h2>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
            <span className="os-big">{pct}<span style={{ fontSize: 18 }}> %</span></span>
            <span className="os-card-meta">{done} von {tasks.length} Tasks</span>
          </div>
          <div className="os-progress"><span style={{ width: `${pct}%` }} /></div>

          <div className="os-props" style={{ marginTop: 8 }}>
            <label htmlFor="pr-status">Status</label>
            <select id="pr-status" className="os-prop-input" value={project.status} onChange={(e) => save({ status: e.target.value as Project["status"] })}>
              {(Object.keys(STATUS_LABEL) as Project["status"][]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
            <label htmlFor="pr-area">Bereich</label>
            <select id="pr-area" className="os-prop-input" value={project.areaId ?? ""} onChange={(e) => save({ areaId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Kein Bereich</option>
              {props.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <span className="os-prop-label">Farbe</span>
            <ColorPicker label="Farbe des Projekts" value={project.color} onChange={(c) => save({ color: c })} />
            <label htmlFor="pr-start">Start</label>
            <input id="pr-start" type="date" className="os-prop-input" value={project.startDate ?? ""} onChange={(e) => save({ startDate: e.target.value || null })} />
            <label htmlFor="pr-end">Ende</label>
            <input id="pr-end" type="date" className="os-prop-input" value={project.endDate ?? ""} onChange={(e) => save({ endDate: e.target.value || null })} />
          </div>

          <label htmlFor="pr-desc" className="os-section-title" style={{ marginTop: 8 }}>Worum geht es?</label>
          <textarea id="pr-desc" className="os-notes" style={{ minHeight: 110 }} value={description} onChange={(e) => setDescription(e.target.value)} onBlur={() => description !== project.description && save({ description })} />

          <span className="os-saved" role="status">{status}</span>
          {confirmDelete ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="os-card-meta">Die Tasks bleiben erhalten, sie verlieren nur die Verbindung zum Projekt.</span>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="os-btn" onClick={async () => { await deleteProjectOffline(project.id); router.push("/projekte"); }}>Projekt löschen</button>
                <button type="button" className="os-btn is-ghost" onClick={() => setConfirmDelete(false)}>Abbrechen</button>
              </div>
            </div>
          ) : (
            <button type="button" className="os-btn is-ghost os-danger" onClick={() => setConfirmDelete(true)}>Projekt löschen</button>
          )}
        </section>
      </div>

      {opened && (
        <TaskDetail
          key={opened.id}
          task={opened}
          columns={props.columns}
          areas={props.areas}
          projects={props.projects}
          onChange={(t) => setTasks((all) => (t.projectId === project.id ? all.map((x) => (x.id === t.id ? t : x)) : all.filter((x) => x.id !== t.id)))}
          onDelete={(id) => { setTasks((all) => all.filter((t) => t.id !== id)); setOpenId(null); }}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  );
}
