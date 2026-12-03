"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { finishFocus, pauseFocus, saveFocusNote } from "@/app/(app)/fokus-actions";
import { setTaskDoneOffline } from "@/lib/offline/actions";
import { clock } from "@/lib/dauer";
import { colorKey, colorStyle } from "@/lib/farben";
import { formatDue, isOverdue } from "@/lib/format";
import type { PlanTask } from "@/lib/fokus-plan";
import { applyTimer, toggleTimer, useTimer } from "./timer";

const Play = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
);
const PauseIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" /></svg>
);
const Check = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7" /></svg>
);

type Free = { title: string; total: number; startedAt: string; color: string | null; label: string | null };

// Leertaste startet oder pausiert den Fokus, solange man nicht in einem Feld tippt
function useSpace(fn: () => void) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, button, a, [contenteditable='true'], [contenteditable='']")) return;
      if (document.querySelector(".os-drawer, .os-dialog[open], dialog[open]")) return;
      if (document.querySelector("[data-timer-task]:hover")) return; // macht TimerRoot
      e.preventDefault();
      ref.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}

// Fokus wie in Quest (17.11.2026): ein ruhiger Screen mit der wichtigsten Aufgabe für heute, sofort startbar
export function FocusScreen(p: { tasks: PlanTask[]; initial: number | null; notes: Record<string, string>; today: string; free: Free | null }) {
  const [sel, setSel] = useState<number | null>(p.initial);
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const list = p.tasks.filter((t) => !hidden.has(t.id));
  const task = list.find((t) => t.id === sel) ?? list[0] ?? null;
  const rest = list.filter((t) => t.id !== task?.id);

  if (p.free) return <FreeScreen free={p.free} rest={list} onPick={setSel} today={p.today} />;

  if (!task) {
    return (
      <section className="os-fx" aria-label="Fokus">
        <div className="os-fx-empty">
          <div className="os-fx-title">Für heute ist nichts eingeplant</div>
          <p className="os-card-meta" style={{ margin: 0 }}>Leg dir im Wochenplan Aufgaben auf heute oder starte unten einen freien Timer.</p>
          <Link href="/tasks?ansicht=planen" className="os-btn os-timer-btn os-fx-main">Woche planen</Link>
        </div>
      </section>
    );
  }

  return (
    <section className="os-fx" aria-label="Fokus">
      <TaskFocus
        key={task.id}
        task={task}
        note={p.notes[`t${task.id}`] ?? ""}
        today={p.today}
        onDone={() => {
          setHidden(new Set(hidden).add(task.id));
          setSel(rest[0]?.id ?? null);
        }}
      />
      {rest.length > 0 && <UpNext tasks={rest} onPick={setSel} today={p.today} />}
    </section>
  );
}

function Chip({ color, label }: { color: string | null; label: string | null }) {
  if (!label) return null;
  return (
    <span className="os-fx-chip" data-color={colorKey(color) ?? "grau"} style={colorStyle(color)}>
      <span className="os-dot-c" />
      {label}
    </span>
  );
}

function TaskFocus({ task, note, today, onDone }: { task: PlanTask; note: string; today: string; onDone: () => void }) {
  const router = useRouter();
  const { running, seconds } = useTimer(`t${task.id}`, task.focusSeconds, task.focusSince);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const late = isOverdue(task.dueDate, today);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setError(await toggleTimer(task.id, () => router.refresh()));
    setBusy(false);
  }
  useSpace(toggle);

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      if (running) {
        const r = await finishFocus(task.id);
        if (!r.ok) return setError(r.error);
        applyTimer({ running: null, key: `t${task.id}`, total: seconds });
      } else {
        await setTaskDoneOffline(task.id, true);
      }
      onDone();
      router.refresh();
    } catch {
      setError("Das hat nicht geklappt. Versuch es noch einmal.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="os-fx-main-col">
      <Chip color={task.color} label={task.projectTitle ?? task.areaName} />
      <Link href={`/tasks?task=${task.id}`} className="os-fx-title">{task.title}</Link>
      {(task.priority > 0 || task.dueDate) && (
        <div className="os-fx-meta">
          {task.priority > 0 && (
            <span className="os-prio" data-p={task.priority} aria-label={`Priorität ${task.priority} von 3`}>
              {[1, 2, 3].map((i) => <span key={i} className={i <= task.priority ? "on" : ""} />)}
            </span>
          )}
          {task.dueDate && <span className={late ? "is-late" : ""}>{late ? `Überfällig seit ${formatDue(task.dueDate, today)}` : formatDue(task.dueDate, today)}</span>}
        </div>
      )}
      <div className="os-fx-clock" aria-live="off">{clock(seconds)}</div>
      <div className={`os-focus-state${running ? " is-running" : ""}`}>
        {running && <span className="os-focus-live" aria-hidden="true" />}
        {running ? "Läuft" : seconds >= 1 ? "Pausiert" : "Bereit"}
      </div>
      <div className="os-fx-actions">
        <button type="button" className={`os-btn os-timer-btn os-fx-main${running ? " is-running" : ""}`} disabled={busy} onClick={toggle}>
          {running ? <PauseIcon /> : <Play />}
          {running ? "Pausieren" : seconds >= 1 ? "Fortsetzen" : "Starten"}
        </button>
        <button type="button" className="os-btn is-ghost os-fx-main" disabled={busy} onClick={finish}>
          <Check /> Abschließen
        </button>
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      {note && (
        <div className="os-focus-note os-fx-note">
          <span className="os-bd-label" data-color="meer">Hier warst du stehen geblieben</span>
          <span>{note}</span>
        </div>
      )}
      {running &&
        (noteOpen ? (
          <div className="os-fx-note">
            <textarea
              className="os-notes"
              style={{ minHeight: 64 }}
              autoFocus
              value={draft}
              placeholder="Wo stehst du, was ist der nächste Schritt?"
              aria-label="Notiz für den Wiedereinstieg"
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => void saveFocusNote(draft)}
            />
          </div>
        ) : (
          <button type="button" className="os-next-btn" onClick={() => setNoteOpen(true)}>Notiz für den Wiedereinstieg</button>
        ))}
    </div>
  );
}

function FreeScreen({ free, rest, onPick, today }: { free: Free; rest: PlanTask[]; onPick: (id: number) => void; today: string }) {
  const router = useRouter();
  const { running, seconds } = useTimer(`x${free.title}`, free.total, free.startedAt);
  const [busy, setBusy] = useState(false);
  async function pause() {
    setBusy(true);
    const r = await pauseFocus();
    setBusy(false);
    if (r.ok) applyTimer(r.state);
    router.refresh();
  }
  useSpace(() => running && void pause());
  return (
    <section className="os-fx" aria-label="Fokus">
      <div className="os-fx-main-col">
        <Chip color={free.color} label={free.label} />
        <div className="os-fx-title">{free.title}</div>
        <div className="os-fx-clock">{clock(seconds)}</div>
        <div className={`os-focus-state${running ? " is-running" : ""}`}>
          {running && <span className="os-focus-live" aria-hidden="true" />}
          {running ? "Läuft" : "Pausiert"}
        </div>
        {running && (
          <div className="os-fx-actions">
            <button type="button" className="os-btn os-timer-btn os-fx-main is-running" disabled={busy} onClick={pause}>
              <PauseIcon /> Pausieren
            </button>
          </div>
        )}
      </div>
      {!running && rest.length > 0 && <UpNext tasks={rest} onPick={onPick} today={today} title="Für heute" />}
    </section>
  );
}

function UpNext({ tasks, onPick, today, title = "Danach" }: { tasks: PlanTask[]; onPick: (id: number) => void; today: string; title?: string }) {
  return (
    <div className="os-fx-next">
      <h2 className="os-section-title">{title}</h2>
      <ul className="os-fx-next-list">
        {tasks.slice(0, 6).map((t) => (
          <li key={t.id}>
            <button type="button" className="os-fx-next-item" onClick={() => { onPick(t.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
              <span className="os-dot-c" data-color={colorKey(t.color) ?? "grau"} style={colorStyle(t.color)} />
              <span className="os-fx-next-title">{t.title}</span>
              {t.priority > 0 && (
                <span className="os-prio" data-p={t.priority} aria-hidden="true">
                  {[1, 2, 3].map((i) => <span key={i} className={i <= t.priority ? "on" : ""} />)}
                </span>
              )}
              {t.dueDate && isOverdue(t.dueDate, today) && <span className="os-card-meta">überfällig</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
