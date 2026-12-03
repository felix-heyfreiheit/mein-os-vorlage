"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { addFocusManual, deleteFocus, finishFocus, pauseFocus, resumeFocus, saveFocusNote, startFocus } from "@/app/(app)/fokus-actions";
import { colorKey, colorStyle } from "@/lib/farben";
import { clock, dur } from "@/lib/dauer";
import { TZ } from "@/lib/format";
import type { FocusCurrent, FocusDayItem, FocusSession } from "@/lib/focus";
import { applyTimer, TaskTimer, useTimer } from "./timer";

const Play = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
);
const Pause = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" /></svg>
);

// ---------- Große Anzeige: was läuft oder zuletzt lief ----------

export function FocusHero({ cur, lastNote }: { cur: FocusCurrent; lastNote: string }) {
  const router = useRouter();
  const key = cur.taskId ? `t${cur.taskId}` : `x${cur.title}`;
  const { running, seconds } = useTimer(key, cur.running ? cur.total : cur.total, cur.running ? cur.startedAt : null);
  const [note, setNote] = useState(cur.note);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const color = cur.projectColor ?? cur.areaColor;

  async function run(fn: () => Promise<{ ok: true; state?: Parameters<typeof applyTimer>[0] } | { ok: false; error: string }>) {
    setBusy(true);
    setError(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.state) applyTimer(r.state);
    router.refresh();
  }

  return (
    <section className="os-card os-focus-hero" aria-label={running ? "Timer läuft" : "Timer pausiert"}>
      {(cur.projectTitle || cur.areaName) && (
        <span className="os-tag os-focus-hero-tag" data-color={colorKey(color)} style={colorStyle(color)}>{cur.projectTitle ?? cur.areaName}</span>
      )}
      <div className="os-focus-title">
        {cur.taskId ? <Link href={`/tasks?task=${cur.taskId}`}>{cur.title}</Link> : cur.title}
      </div>
      <div className="os-focus-clock" aria-live="off">{clock(seconds)}</div>
      <div className={`os-focus-state${running ? " is-running" : ""}`}>
        {running && <span className="os-focus-live" aria-hidden="true" />}
        {running ? "Läuft" : "Pausiert"}
      </div>
      <div className="os-focus-actions">
        {running ? (
          <button type="button" className="os-btn os-timer-btn is-running os-focus-main-btn" disabled={busy} onClick={() => run(pauseFocus)}>
            <Pause /> Pausieren
          </button>
        ) : (
          <button type="button" className="os-btn os-timer-btn os-focus-main-btn" disabled={busy} onClick={() => run(resumeFocus)}>
            <Play /> Fortsetzen
          </button>
        )}
        {cur.taskId && (
          <button type="button" className="os-btn is-ghost os-focus-main-btn" disabled={busy} onClick={() => run(() => finishFocus(cur.taskId))}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7" /></svg>
            Abschließen
          </button>
        )}
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      {lastNote && lastNote !== note && (
        <div className="os-focus-note">
          <span className="os-bd-label" data-color="meer">Hier warst du stehen geblieben</span>
          <span>{lastNote}</span>
        </div>
      )}
      <div className="os-focus-stop">
        <label htmlFor="focus-note" className="os-section-title">Notiz für den Wiedereinstieg <span className="os-card-meta">freiwillig</span></label>
        <textarea
          id="focus-note"
          className="os-notes"
          style={{ minHeight: 64 }}
          value={note}
          placeholder="Wo stehst du, was ist der nächste Schritt?"
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => note !== cur.note && void saveFocusNote(note)}
        />
      </div>
    </section>
  );
}

// ---------- Timer starten ----------

type Opt = { id: number; title: string; project?: string | null };

export function FocusStart(p: { tasks: Opt[]; projects: Opt[]; notes: Record<string, string>; presetTask?: number | null; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(!p.compact || !!p.presetTask);
  const [taskId, setTaskId] = useState<string>(p.presetTask ? String(p.presetTask) : "");
  const [projectId, setProjectId] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hint = taskId ? p.notes[`t${taskId}`] : projectId ? p.notes[`p${projectId}`] : "";

  async function go() {
    setBusy(true);
    setError(null);
    const r = await startFocus({ taskId: taskId ? Number(taskId) : null, projectId: projectId ? Number(projectId) : null, title });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    applyTimer(r.state);
    setOpen(!p.compact);
    router.refresh();
  }

  if (!open) {
    return (
      <button type="button" className="os-btn is-ghost os-focus-new" onClick={() => setOpen(true)}>
        <Play size={14} /> Anderen Timer starten
      </button>
    );
  }

  return (
    <section className="os-card os-focus-start" aria-labelledby="focus-start">
      <div className="os-card-head">
        <h2 id="focus-start" className="os-card-title">Timer starten</h2>
        {p.compact && <button type="button" className="os-next-btn" onClick={() => setOpen(false)}>Abbrechen</button>}
      </div>
      <p className="os-card-meta" style={{ margin: 0 }}>
        Die Zeit läuft im Hintergrund mit, bis du pausierst. Am Mac geht es noch schneller: mit der Maus über eine Aufgabe und Leertaste drücken.
      </p>
      <div className="os-form-grid">
        <label htmlFor="focus-task">Aufgabe</label>
        <select id="focus-task" className="os-select" value={taskId} onChange={(e) => { setTaskId(e.target.value); if (e.target.value) setProjectId(""); }}>
          <option value="">Keine bestimmte Aufgabe</option>
          {p.tasks.map((t) => (
            <option key={t.id} value={t.id}>{t.title}{t.project ? ` · ${t.project}` : ""}</option>
          ))}
        </select>
        {!taskId && (
          <>
            <label htmlFor="focus-title">Woran?</label>
            <input id="focus-title" className="os-text-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Skript Video 8" maxLength={200} />
            <label htmlFor="focus-project">Projekt</label>
            <select id="focus-project" className="os-select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">Ohne Projekt</option>
              {p.projects.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
          </>
        )}
      </div>
      {hint && (
        <div className="os-focus-note">
          <span className="os-bd-label" data-color="meer">Letztes Mal hier stehen geblieben</span>
          <span>{hint}</span>
        </div>
      )}
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <button type="button" className="os-btn os-timer-btn os-focus-go" disabled={busy} onClick={go}>
        <Play /> {busy ? "Startet …" : "Timer starten"}
      </button>
    </section>
  );
}

// ---------- Heute: woran du gearbeitet hast, mit Start und Pause ----------

function FreeTimer({ item }: { item: FocusDayItem }) {
  const router = useRouter();
  const { running, seconds } = useTimer(`x${item.title}`, item.total, item.runningSince);
  return (
    <button
      type="button"
      className={`os-timer${running ? " is-running" : ""}`}
      aria-pressed={running}
      aria-label={running ? `Timer pausieren, ${clock(seconds)}` : `Timer fortsetzen, ${clock(seconds)}`}
      onClick={async () => {
        const r = running ? await pauseFocus() : await startFocus({ title: item.title, projectId: item.projectId });
        if (r.ok) applyTimer(r.state);
        router.refresh();
      }}
    >
      {running ? <Pause size={12} /> : <Play size={12} />}
      <span className="os-timer-time">{clock(seconds)}</span>
    </button>
  );
}

export function FocusToday({ items, today }: { items: FocusDayItem[]; today: number }) {
  return (
    <section className="os-card" aria-labelledby="focus-today">
      <div className="os-card-head">
        <h2 id="focus-today" className="os-card-title">Heute</h2>
        <span className="os-tile-count">{dur(today)}</span>
      </div>
      {items.length === 0 ? (
        <p className="os-card-meta" style={{ margin: 0 }}>Heute läuft noch keine Zeit. Starte oben einen Timer oder an einer Aufgabe im Board.</p>
      ) : (
        <ul className="os-list">
          {items.map((it) => (
            <li key={it.key} className={`os-focus-item${it.done ? " is-done" : ""}`} data-timer-task={it.taskId && !it.done ? it.taskId : undefined}>
              <span className="os-dot-c" style={colorStyle(it.color)} data-color={colorKey(it.color) ?? "grau"} />
              <span className="os-focus-item-main">
                <span className="os-tile-text" style={{ fontWeight: 500 }}>
                  {it.taskId ? <Link href={`/tasks?task=${it.taskId}`} className="os-plain-link">{it.title}</Link> : it.title}
                </span>
                <span className="os-card-meta">
                  {it.projectTitle ?? "Ohne Projekt"}{it.done ? " · erledigt" : ""}
                </span>
              </span>
              {it.done ? (
                <span className="os-focus-item-dur">{clock(it.total)}</span>
              ) : it.taskId ? (
                <TaskTimer taskId={it.taskId} base={it.total} startedAt={it.runningSince} />
              ) : (
                <FreeTimer item={it} />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- Liste und Nachtragen ----------

export function FocusList(p: { sessions: FocusSession[]; tasks: Opt[]; projects: Opt[]; today: string }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: "", taskId: "", projectId: "", date: p.today, start: "09:00", minutes: "50", note: "" });
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const fmtTime = (iso: string) => new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(iso));
  const fmtDay = (iso: string) => new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: TZ }).format(new Date(iso));

  async function add() {
    setError(null);
    const r = await addFocusManual({
      title: form.title,
      taskId: form.taskId ? Number(form.taskId) : null,
      projectId: form.projectId ? Number(form.projectId) : null,
      date: form.date,
      start: form.start,
      minutes: Number(form.minutes),
      note: form.note,
    });
    if (!r.ok) return setError(r.error);
    setAdding(false);
    router.refresh();
  }

  const done = p.sessions.filter((s) => s.endedAt);
  return (
    <section className="os-card" aria-labelledby="focus-list">
      <div className="os-card-head">
        <h2 id="focus-list" className="os-card-title">Einträge diese Woche</h2>
        <button type="button" className="os-next-btn" onClick={() => setAdding(!adding)}>{adding ? "Abbrechen" : "Zeit nachtragen"}</button>
      </div>
      {adding && (
        <div className="os-focus-add">
          <div className="os-form-grid">
            <label htmlFor="fa-task">Aufgabe</label>
            <select id="fa-task" className="os-select" value={form.taskId} onChange={(e) => setForm({ ...form, taskId: e.target.value })}>
              <option value="">Keine bestimmte Aufgabe</option>
              {p.tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
            {!form.taskId && (
              <>
                <label htmlFor="fa-title">Woran?</label>
                <input id="fa-title" className="os-text-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                <label htmlFor="fa-project">Projekt</label>
                <select id="fa-project" className="os-select" value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
                  <option value="">Ohne Projekt</option>
                  {p.projects.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                </select>
              </>
            )}
            <label htmlFor="fa-date">Wann</label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input id="fa-date" type="date" className="os-text-input" style={{ width: 150 }} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
              <input aria-label="Beginn" type="time" className="os-text-input" style={{ width: 110 }} value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
              <input aria-label="Minuten" type="number" min={1} max={720} className="os-text-input" style={{ width: 90 }} value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} />
              <span className="os-card-meta" style={{ alignSelf: "center" }}>min</span>
            </div>
          </div>
          {error && <p className="os-error" style={{ margin: 0 }}>{error}</p>}
          <button type="button" className="os-btn" style={{ alignSelf: "flex-start" }} onClick={add}>Eintragen</button>
        </div>
      )}
      {done.length === 0 ? (
        <p className="os-card-meta" style={{ margin: 0 }}>Diese Woche noch keine Fokuszeit.</p>
      ) : (
        <ul className="os-list">
          {done.map((s) => (
            <li key={s.id} className="os-focus-item">
              <span className="os-dot-c" style={colorStyle(s.projectColor ?? s.areaColor)} data-color={colorKey(s.projectColor ?? s.areaColor) ?? "grau"} />
              <span className="os-focus-item-main">
                <span className="os-tile-text" style={{ fontWeight: 500 }}>{s.title}</span>
                <span className="os-card-meta">
                  {fmtDay(s.startedAt)}, {fmtTime(s.startedAt)} bis {s.endedAt ? fmtTime(s.endedAt) : ""}{s.manual ? " · nachgetragen" : ""}
                  {s.projectTitle ? ` · ${s.projectTitle}` : ""}
                </span>
                {s.note && <span className="os-focus-item-note">{s.note}</span>}
              </span>
              <span className="os-focus-item-dur">{dur(s.seconds)}</span>
              {confirm === s.id ? (
                <button type="button" className="os-next-btn os-danger" onClick={async () => { await deleteFocus(s.id); setConfirm(null); router.refresh(); }}>Löschen</button>
              ) : (
                <button type="button" className="os-mini-btn" aria-label={`Eintrag ${s.title} löschen`} onClick={() => setConfirm(s.id)}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
