"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toggleTaskTimer, type RunningTimer, type TimerState } from "@/app/(app)/fokus-actions";
import { clock } from "@/lib/dauer";

// Ein gemeinsamer Zustand für alle Timer im Browser: Karten, Aufgaben-Detail, Sidebar und Fokus-Seite zeigen
// dasselbe, ohne dass jede Seite neu laden muss. Startwert kommt vom Server (TimerRoot im Layout).
type Store = { ready: boolean; running: RunningTimer | null; totals: Record<string, number> };
const INITIAL: Store = { ready: false, running: null, totals: {} };
let store: Store = INITIAL;
const subs = new Set<() => void>();
function set(next: Partial<Store>) {
  store = { ...store, ...next };
  subs.forEach((f) => f());
}
function useStore(): Store {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => store,
    () => INITIAL,
  );
}

export function applyTimer(state: TimerState) {
  const totals = state.key ? { ...store.totals, [state.key]: state.total } : store.totals;
  set({ ready: true, running: state.running, totals });
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [active]);
  return now;
}

const since = (iso: string, now: number) => Math.max(0, (now - new Date(iso).getTime()) / 1000);

// Zeit und Zustand zu einem Schlüssel („t12“ oder „x<Titel>“). base/startedAt: was der Server beim Laden wusste.
export function useTimer(key: string, base: number, startedAt: string | null) {
  const s = useStore();
  const run = s.ready ? (s.running?.key === key ? s.running : null) : startedAt ? { startedAt, base } : null;
  const now = useNow(!!run);
  const seconds = run ? run.base + since(run.startedAt, now) : (s.totals[key] ?? base);
  known.set(key, s.totals[key] ?? base);
  return { running: !!run, seconds };
}

// Erfasste Zeit je Schlüssel, wie die Karten sie zuletzt gezeigt haben (für das sofortige Umschalten)
const known = new Map<string, number>();

// Läuft gerade irgendein Timer (für die Sidebar)
export function useRunningTimer(initial: RunningTimer | null) {
  const s = useStore();
  const run = s.ready ? s.running : initial;
  const now = useNow(!!run);
  return run ? { ...run, seconds: run.base + since(run.startedAt, now) } : null;
}

// Aufgabe erledigt: läuft ihr Timer, endet er sofort auch im Browser (der Server beendet ihn per Trigger)
export function stopTimerForTask(taskId: number) {
  const run = store.running;
  if (!run || run.taskId !== taskId) return;
  set({ ready: true, running: null, totals: { ...store.totals, [run.key]: run.base + since(run.startedAt, Date.now()) } });
}

// Schaltet sofort im Browser um und gleicht danach mit dem Server ab. Bei weit entferntem Server dauert jede Antwort
// spürbar (26.11.2026: Leertaste wirkte träge), deshalb nicht auf sie warten.
let busy = false;
export async function toggleTimer(taskId: number, refresh: () => void): Promise<string | null> {
  if (busy) return null;
  busy = true;
  const before = store;
  const key = `t${taskId}`;
  const now = Date.now();
  const prev = store.running;
  const totals = { ...store.totals };
  if (prev) totals[prev.key] = prev.base + since(prev.startedAt, now);
  if (prev?.key === key) {
    set({ ready: true, running: null, totals });
  } else {
    const card = document.querySelector<HTMLElement>(`[data-timer-task="${taskId}"]`);
    const title = card?.querySelector("[class*='title']")?.textContent?.trim() ?? prev?.title ?? "";
    const base = totals[key] ?? known.get(key) ?? 0;
    set({ ready: true, running: { key, taskId, title, startedAt: new Date(now).toISOString(), base }, totals });
  }
  try {
    const r = await toggleTaskTimer(taskId);
    if (!r.ok) {
      set(before);
      return r.error;
    }
    applyTimer(r.state);
    refresh();
    return null;
  } catch {
    set(before);
    return "Timer ließ sich nicht umschalten. Bist du online?";
  } finally {
    busy = false;
  }
}

const Play = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
);
const Pause = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" /></svg>
);

// Auf Kanban-Karten kein Knopf (11.11.2026): Zeit loggt die Leertaste über der Karte, sichtbar ist nur die laufende Zeit
export function TaskTimeBadge({ taskId, base, startedAt }: { taskId: number; base: number; startedAt: string | null }) {
  const { running, seconds } = useTimer(`t${taskId}`, base, startedAt);
  if (!running) return null;
  return (
    <span className="os-time-badge" title="Läuft. Leertaste über der Karte pausiert.">
      <span className="os-focus-live" aria-hidden="true" />
      {clock(seconds)}
    </span>
  );
}

// Kleiner Timer-Knopf in Listen: Zeit plus Start oder Pause
export function TaskTimer({ taskId, base, startedAt }: { taskId: number; base: number; startedAt: string | null }) {
  const router = useRouter();
  const { running, seconds } = useTimer(`t${taskId}`, base, startedAt);
  const has = running || seconds >= 1;
  return (
    <button
      type="button"
      className={`os-timer${running ? " is-running" : ""}${has ? "" : " is-idle"}`}
      aria-pressed={running}
      aria-label={running ? `Timer pausieren, ${clock(seconds)} erfasst` : has ? `Timer starten, ${clock(seconds)} erfasst` : "Timer starten"}
      title={running ? "Pausieren (Leertaste)" : "Timer starten (Leertaste)"}
      onClick={(e) => {
        e.stopPropagation();
        void toggleTimer(taskId, () => router.refresh());
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {running ? <Pause /> : <Play />}
      {has && <span className="os-timer-time">{clock(seconds)}</span>}
    </button>
  );
}

// Größere Variante im Aufgaben-Detail
export function TaskTimerControl({ taskId, base, startedAt }: { taskId: number; base: number; startedAt: string | null }) {
  const router = useRouter();
  const { running, seconds } = useTimer(`t${taskId}`, base, startedAt);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="os-timer-control">
      <span className="os-timer-control-time">
        {running && <span className="os-focus-live" aria-hidden="true" />}
        <strong>{clock(seconds)}</strong>
        <span className="os-card-meta">{running ? "läuft" : seconds >= 1 ? "erfasst" : "noch keine Zeit"}</span>
      </span>
      <button
        type="button"
        className={`os-btn os-timer-btn${running ? " is-running" : ""}`}
        onClick={async () => setError(await toggleTimer(taskId, () => router.refresh()))}
      >
        {running ? <Pause /> : <Play />}
        {running ? "Pausieren" : seconds >= 1 ? "Fortsetzen" : "Timer starten"}
      </button>
      {error && <p className="os-error" style={{ margin: 0, width: "100%" }}>{error}</p>}
    </div>
  );
}

// Im Layout: übernimmt den Stand vom Server und startet den Timer per Leertaste über einer Karte
export function TimerRoot({ running }: { running: RunningTimer | null }) {
  const router = useRouter();
  const key = running ? `${running.key}|${running.startedAt}` : "";
  useEffect(() => {
    set({ ready: true, running });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur bei echtem Wechsel übernehmen
  }, [key]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']")) return;
      if (document.querySelector(".os-drawer, .os-dialog[open], dialog[open]")) return;
      const el = document.querySelector<HTMLElement>("[data-timer-task]:hover") ?? target?.closest<HTMLElement>("[data-timer-task]") ?? null;
      const id = Number(el?.dataset.timerTask);
      // Ohne Karte unter der Maus bleibt die Leertaste normal (z. B. Knopf drücken).
      // Mit Karte gewinnt der Timer, auch wenn gerade ein Knopf den Fokus hat:
      // In Planen ist die Karte selbst ein Knopf, nach einem Klick hing die Leertaste sonst dort fest.
      if (!id) return;
      e.preventDefault();
      void toggleTimer(id, () => router.refresh());
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [router]);

  return null;
}
