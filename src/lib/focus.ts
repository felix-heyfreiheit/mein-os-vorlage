import "server-only";
import { db } from "./db";
import { addDays, todayISO } from "./format";
import { fromZoned, weekStart, zoned } from "./zeit";

export type FocusSession = {
  id: number;
  title: string;
  taskId: number | null;
  projectId: number | null;
  projectTitle: string | null;
  projectColor: string | null;
  areaName: string | null;
  areaColor: string | null;
  startedAt: string;
  endedAt: string | null;
  plannedMinutes: number | null;
  note: string;
  manual: boolean;
  seconds: number; // bisherige Dauer
};

const SELECT = `
  SELECT f.id, f.title, f.task_id, f.project_id, p.title AS project_title, p.color AS project_color,
         a.name AS area_name, a.color AS area_color, f.started_at, f.ended_at, f.planned_minutes, f.note, f.manual,
         extract(epoch FROM (coalesce(f.ended_at, now()) - f.started_at))::int AS seconds
  FROM focus_sessions f
  LEFT JOIN projects p ON p.id = f.project_id
  LEFT JOIN areas a ON a.id = f.area_id`;

type Row = {
  id: number;
  title: string;
  task_id: number | null;
  project_id: number | null;
  project_title: string | null;
  project_color: string | null;
  area_name: string | null;
  area_color: string | null;
  started_at: Date;
  ended_at: Date | null;
  planned_minutes: number | null;
  note: string;
  manual: boolean;
  seconds: number;
};

function map(r: Row): FocusSession {
  return {
    id: r.id,
    title: r.title,
    taskId: r.task_id,
    projectId: r.project_id,
    projectTitle: r.project_title,
    projectColor: r.project_color,
    areaName: r.area_name,
    areaColor: r.area_color,
    startedAt: r.started_at.toISOString(),
    endedAt: r.ended_at?.toISOString() ?? null,
    plannedMinutes: r.planned_minutes,
    note: r.note,
    manual: r.manual,
    seconds: Math.max(0, r.seconds),
  };
}

export async function runningFocus(): Promise<FocusSession | null> {
  const { rows } = await db().query<Row>(`${SELECT} WHERE f.ended_at IS NULL LIMIT 1`);
  return rows[0] ? map(rows[0]) : null;
}

// Letzte Wiedereinstiegs-Notiz der letzten Tage (für Startseite und Fokus-Seite)
export async function lastFocusNote(days = 4): Promise<FocusSession | null> {
  const { rows } = await db().query<Row>(
    `${SELECT} WHERE f.ended_at IS NOT NULL AND f.note <> '' AND f.ended_at > now() - ($1 || ' days')::interval ORDER BY f.ended_at DESC LIMIT 1`,
    [days],
  );
  return rows[0] ? map(rows[0]) : null;
}

// Letzte Notiz zu einer bestimmten Aufgabe oder einem Projekt (beim Start anzeigen)
export async function noteFor(taskId: number | null, projectId: number | null): Promise<string> {
  if (!taskId && !projectId) return "";
  const { rows } = await db().query(
    `SELECT note FROM focus_sessions WHERE note <> '' AND (($1::int IS NOT NULL AND task_id = $1) OR ($1::int IS NULL AND project_id = $2))
     ORDER BY ended_at DESC NULLS LAST LIMIT 1`,
    [taskId, projectId],
  );
  return rows[0]?.note ?? "";
}

export async function sessionsBetween(fromIso: string, toIsoExclusive: string): Promise<FocusSession[]> {
  const { rows } = await db().query<Row>(`${SELECT} WHERE f.started_at >= $1 AND f.started_at < $2 ORDER BY f.started_at DESC`, [
    fromZoned(fromIso),
    fromZoned(toIsoExclusive),
  ]);
  return rows.map(map);
}

export type FocusWeek = {
  weekStart: string;
  days: { iso: string; seconds: number }[];
  projects: { title: string; color: string | null; seconds: number }[];
  total: number;
  today: number;
  sessions: FocusSession[];
};

export async function focusWeek(anyDay = todayISO()): Promise<FocusWeek> {
  const start = weekStart(anyDay);
  const end = addDays(start, 7);
  const sessions = await sessionsBetween(start, end);
  const today = todayISO();
  const days = Array.from({ length: 7 }, (_, i) => ({ iso: addDays(start, i), seconds: 0 }));
  const byProject = new Map<string, { title: string; color: string | null; seconds: number }>();
  for (const s of sessions) {
    const day = zoned(new Date(s.startedAt)).date;
    const d = days.find((x) => x.iso === day);
    if (d) d.seconds += s.seconds;
    const key = s.projectTitle ?? s.areaName ?? "Ohne Projekt";
    const color = s.projectColor ?? s.areaColor ?? null;
    const p = byProject.get(key) ?? { title: key, color, seconds: 0 };
    p.seconds += s.seconds;
    byProject.set(key, p);
  }
  const total = days.reduce((a, d) => a + d.seconds, 0);
  return {
    weekStart: start,
    days,
    projects: [...byProject.values()].sort((a, b) => b.seconds - a.seconds),
    total,
    today: days.find((d) => d.iso === today)?.seconds ?? 0,
    sessions,
  };
}

// ---------- Zeit loggen wie bei Quest: Start, Pause, Fortsetzen ----------

// Was gerade läuft oder zuletzt lief (für die große Anzeige auf der Fokus-Seite).
// total = erfasste Zeit dieser Aufgabe (oder dieses Titels ohne Aufgabe) aus abgeschlossenen Abschnitten.
export type FocusCurrent = FocusSession & { running: boolean; total: number };

export async function currentFocus(): Promise<FocusCurrent | null> {
  const { rows } = await db().query<Row>(
    `${SELECT} WHERE f.ended_at IS NULL OR f.ended_at > now() - interval '18 hours' ORDER BY (f.ended_at IS NULL) DESC, f.started_at DESC LIMIT 1`,
  );
  if (!rows[0]) return null;
  const s = map(rows[0]);
  // Abgeschlossene Aufgaben zeigen wir nicht mehr als „pausiert“
  if (s.taskId && s.endedAt) {
    const done = await db().query("SELECT completed_at FROM tasks WHERE id = $1", [s.taskId]);
    if (done.rows[0]?.completed_at) return null;
  }
  const { rows: t } = await db().query(
    `SELECT coalesce(sum(extract(epoch FROM ended_at - started_at)), 0)::int AS n FROM focus_sessions
     WHERE ended_at IS NOT NULL AND (($1::int IS NOT NULL AND task_id = $1) OR ($1::int IS NULL AND task_id IS NULL AND title = $2))`,
    [s.taskId, s.title],
  );
  return { ...s, running: !s.endedAt, total: t[0]?.n ?? 0 };
}

// Woran heute gearbeitet wurde, je Aufgabe (oder Titel) zusammengefasst
export type FocusDayItem = {
  key: string;
  taskId: number | null;
  projectId: number | null;
  title: string;
  projectTitle: string | null;
  color: string | null;
  seconds: number; // heute, abgeschlossene Abschnitte
  total: number; // insgesamt, abgeschlossene Abschnitte
  runningSince: string | null;
  done: boolean;
};

export async function focusToday(): Promise<FocusDayItem[]> {
  const today = todayISO();
  const { rows } = await db().query(
    `SELECT coalesce('t' || f.task_id, 'x' || f.title) AS key, f.task_id, max(f.project_id) AS project_id,
            max(coalesce(t.title, f.title)) AS title, max(p.title) AS project_title, max(coalesce(p.color, a.color)) AS color,
            coalesce(sum(extract(epoch FROM f.ended_at - f.started_at)) FILTER (WHERE f.ended_at IS NOT NULL), 0)::int AS seconds,
            max(f.started_at) FILTER (WHERE f.ended_at IS NULL) AS running_since,
            max(f.started_at) AS last_start,
            bool_or(t.completed_at IS NOT NULL) AS done
     FROM focus_sessions f
     LEFT JOIN tasks t ON t.id = f.task_id
     LEFT JOIN projects p ON p.id = f.project_id
     LEFT JOIN areas a ON a.id = f.area_id
     WHERE f.started_at >= $1 OR f.ended_at IS NULL
     GROUP BY 1, 2
     ORDER BY (max(f.started_at) FILTER (WHERE f.ended_at IS NULL)) IS NULL, last_start DESC`,
    [fromZoned(today)],
  );
  const ids = rows.filter((r) => r.task_id).map((r) => r.task_id as number);
  const totals = new Map<number, number>();
  if (ids.length) {
    const { rows: t } = await db().query(
      `SELECT task_id, sum(extract(epoch FROM ended_at - started_at))::int AS n FROM focus_sessions
       WHERE task_id = ANY($1::int[]) AND ended_at IS NOT NULL GROUP BY task_id`,
      [ids],
    );
    for (const r of t) totals.set(r.task_id, r.n);
  }
  return rows.map((r) => ({
    key: r.key,
    taskId: r.task_id,
    projectId: r.project_id,
    title: r.title,
    projectTitle: r.project_title,
    color: r.color,
    seconds: r.seconds,
    total: r.task_id ? (totals.get(r.task_id) ?? r.seconds) : r.seconds,
    runningSince: r.running_since ? (r.running_since as Date).toISOString() : null,
    done: !!r.done,
  }));
}

// Meldungen nur zurückhalten, solange ein Timer frisch läuft. Ein vergessener Timer soll nicht alles verschlucken.
export async function focusHoldsPush(): Promise<boolean> {
  const f = await runningFocus();
  return !!f && f.seconds < 4 * 3600;
}

// Laufender Timer für die Anzeige überall (Sidebar, Karten): mit der vorher erfassten Zeit
export async function runningTimer(): Promise<{ key: string; taskId: number | null; title: string; startedAt: string; base: number } | null> {
  const f = await runningFocus();
  if (!f) return null;
  const { rows } = await db().query(
    `SELECT coalesce(sum(extract(epoch FROM ended_at - started_at)), 0)::int AS n FROM focus_sessions
     WHERE ended_at IS NOT NULL AND (($1::int IS NOT NULL AND task_id = $1) OR ($1::int IS NULL AND task_id IS NULL AND title = $2))`,
    [f.taskId, f.title],
  );
  return { key: f.taskId ? `t${f.taskId}` : `x${f.title}`, taskId: f.taskId, title: f.title, startedAt: f.startedAt, base: rows[0]?.n ?? 0 };
}
