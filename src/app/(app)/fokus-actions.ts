"use server";

import { hasSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { releaseHeld } from "@/lib/scheduler";
import { fromZoned } from "@/lib/zeit";

// Fokus-Zeit loggen wie bei Quest: Timer an einer Aufgabe starten, pausieren, fortsetzen. Jeder Abschnitt von
// Start bis Pause ist eine Zeile in focus_sessions, es läuft höchstens einer. Erwartbare Fehler als Rückgabewert
// (Next zeigt Ausnahmetexte in Produktion nicht an).
type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

// key: „t12“ für Aufgabe 12, „x<Titel>“ für einen freien Timer ohne Aufgabe
export type RunningTimer = { key: string; taskId: number | null; title: string; startedAt: string; base: number };
export type TimerState = {
  running: RunningTimer | null;
  key: string | null; // worum es ging
  total: number; // erfasste Zeit dazu aus abgeschlossenen Abschnitten
};
type TimerResult = { ok: true; state: TimerState } | { ok: false; error: string };

function id(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Projekt und Bereich kommen von der Aufgabe, wenn eine gewählt ist
async function context(taskId: number | null, projectId: number | null) {
  if (taskId) {
    const { rows } = await db().query("SELECT title, project_id, area_id FROM tasks WHERE id = $1", [taskId]);
    if (rows[0]) return { title: rows[0].title as string, projectId: rows[0].project_id ?? projectId, areaId: rows[0].area_id as number | null };
  }
  if (projectId) {
    const { rows } = await db().query("SELECT title, area_id FROM projects WHERE id = $1", [projectId]);
    if (rows[0]) return { title: rows[0].title as string, projectId, areaId: rows[0].area_id as number | null };
  }
  return { title: "", projectId: null, areaId: null };
}

const keyOf = (taskId: number | null, title: string) => (taskId ? `t${taskId}` : `x${title}`);

async function totalFor(taskId: number | null, title: string): Promise<number> {
  const { rows } = await db().query(
    `SELECT coalesce(sum(extract(epoch FROM ended_at - started_at)), 0)::int AS n FROM focus_sessions
     WHERE ended_at IS NOT NULL AND (($1::int IS NOT NULL AND task_id = $1) OR ($1::int IS NULL AND task_id IS NULL AND title = $2))`,
    [taskId, title],
  );
  return rows[0]?.n ?? 0;
}

// Laufenden Abschnitt beenden. Gibt die Aufgabe zurück, an der er lief.
async function endRunning(): Promise<{ taskId: number | null; title: string } | null> {
  const { rows } = await db().query("UPDATE focus_sessions SET ended_at = now() WHERE ended_at IS NULL RETURNING task_id, title");
  if (!rows[0]) return null;
  // Während des Fokus zurückgehaltene Meldung jetzt schicken
  void releaseHeld().catch((err) => console.error("[push]", err));
  return { taskId: rows[0].task_id, title: rows[0].title };
}

async function paused(taskId: number | null, title: string): Promise<TimerState> {
  return { running: null, key: keyOf(taskId, title), total: await totalFor(taskId, title) };
}

async function begin(input: { taskId: number | null; projectId: number | null; title: string }): Promise<TimerState | string> {
  const ctx = await context(input.taskId, input.projectId);
  const title = (input.title.trim() || ctx.title).slice(0, 200);
  if (!title) return "Woran arbeitest du? Wähl eine Aufgabe oder schreib einen Titel.";
  const client = await db().connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE focus_sessions SET ended_at = now() WHERE ended_at IS NULL");
    const { rows } = await client.query(
      "INSERT INTO focus_sessions (title, task_id, project_id, area_id) VALUES ($1, $2, $3, $4) RETURNING started_at",
      [title, input.taskId, ctx.projectId, ctx.areaId],
    );
    await client.query("COMMIT");
    const base = await totalFor(input.taskId, title);
    const key = keyOf(input.taskId, title);
    return { running: { key, taskId: input.taskId, title, startedAt: (rows[0].started_at as Date).toISOString(), base }, key, total: base };
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Timer starten:", err);
    return "Der Timer ließ sich nicht starten.";
  } finally {
    client.release();
  }
}

// Timer an einer Aufgabe an oder aus (Knopf auf der Karte, Leertaste über der Karte)
export async function toggleTaskTimer(taskId: number): Promise<TimerResult> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const t = id(taskId);
  if (!t) return fail("Unbekannte Aufgabe");
  const { rows } = await db().query("SELECT title FROM focus_sessions WHERE ended_at IS NULL AND task_id = $1", [t]);
  if (rows[0]) {
    await endRunning();
    return { ok: true, state: await paused(t, rows[0].title) };
  }
  const r = await begin({ taskId: t, projectId: null, title: "" });
  return typeof r === "string" ? fail(r) : { ok: true, state: r };
}

// Timer frei starten (Fokus-Seite): mit Aufgabe, oder mit Titel und Projekt
export async function startFocus(input: { taskId?: number | null; projectId?: number | null; title?: string }): Promise<TimerResult> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const r = await begin({ taskId: id(input.taskId), projectId: id(input.projectId), title: typeof input.title === "string" ? input.title : "" });
  return typeof r === "string" ? fail(r) : { ok: true, state: r };
}

export async function pauseFocus(): Promise<TimerResult> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const ended = await endRunning();
  if (!ended) return { ok: true, state: { running: null, key: null, total: 0 } };
  return { ok: true, state: await paused(ended.taskId, ended.title) };
}

// Den zuletzt gelaufenen Timer fortsetzen
export async function resumeFocus(): Promise<TimerResult> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const { rows } = await db().query("SELECT task_id, project_id, title FROM focus_sessions ORDER BY started_at DESC LIMIT 1");
  if (!rows[0]) return fail("Es gibt noch keinen Timer zum Fortsetzen.");
  const r = await begin({ taskId: rows[0].task_id, projectId: rows[0].project_id, title: rows[0].title });
  return typeof r === "string" ? fail(r) : { ok: true, state: r };
}

// Abschließen: Timer stoppen und die Aufgabe als erledigt markieren
export async function finishFocus(taskId: number | null): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  await endRunning();
  const t = id(taskId);
  if (t) {
    await db().query(
      "UPDATE tasks SET column_id = (SELECT id FROM board_columns WHERE role = 'done'), completed_at = now(), updated_at = now() WHERE id = $1",
      [t],
    );
  }
  return { ok: true };
}

// Notiz für den Wiedereinstieg am letzten Abschnitt speichern (freiwillig)
export async function saveFocusNote(note: string): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const text = typeof note === "string" ? note.trim().slice(0, 2000) : "";
  await db().query("UPDATE focus_sessions SET note = $1 WHERE id = (SELECT id FROM focus_sessions ORDER BY started_at DESC LIMIT 1)", [text]);
  return { ok: true };
}

// Vergessen zu starten: Zeit nachtragen
export async function addFocusManual(input: { title?: string; taskId?: number | null; projectId?: number | null; date: string; start: string; minutes: number; note?: string }): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.start)) return fail("Datum oder Uhrzeit fehlt");
  const minutes = Number(input.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720) return fail("Dauer zwischen 1 und 720 Minuten");
  const taskId = id(input.taskId);
  const ctx = await context(taskId, id(input.projectId));
  const title = (input.title?.trim() || ctx.title).slice(0, 200);
  if (!title) return fail("Titel fehlt");
  const [h, m] = input.start.split(":").map(Number);
  const start = fromZoned(input.date, h * 60 + m);
  const end = new Date(start.getTime() + minutes * 60_000);
  if (end.getTime() > Date.now() + 60_000) return fail("Das liegt in der Zukunft");
  await db().query(
    "INSERT INTO focus_sessions (title, task_id, project_id, area_id, started_at, ended_at, note, manual) VALUES ($1, $2, $3, $4, $5, $6, $7, true)",
    [title, taskId, ctx.projectId, ctx.areaId, start, end, (input.note ?? "").slice(0, 2000)],
  );
  return { ok: true };
}

export async function deleteFocus(sessionId: number): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const n = id(sessionId);
  if (!n) return fail("Unbekannter Eintrag");
  await db().query("DELETE FROM focus_sessions WHERE id = $1", [n]);
  return { ok: true };
}

// ---------- Zeit loggen im Kalender (27.11.2026: wie bei Quest nachträglich Blöcke ziehen) ----------
// Ein Block = ein Abschnitt in focus_sessions. Ohne id neu (manual = true), mit id verschieben oder ändern.
// Blöcke dürfen sich nicht überschneiden, sonst zählt die Wochenauswertung doppelt.
export type LogBlockInput = {
  id?: number | null;
  start: string; // Zeitpunkt (ISO)
  end: string;
  taskId?: number | null;
  projectId?: number | null;
  title?: string;
  note?: string;
};
export async function saveFocusBlock(input: LogBlockInput): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const start = new Date(input.start);
  const end = new Date(input.end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return fail("Start oder Ende fehlt");
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  if (minutes < 1) return fail("Das Ende liegt vor dem Start");
  if (minutes > 720) return fail("Höchstens 12 Stunden am Stück");
  if (end.getTime() > Date.now() + 60_000) return fail("Das liegt in der Zukunft");
  const blockId = id(input.id);
  if (blockId) {
    const { rows } = await db().query("SELECT ended_at FROM focus_sessions WHERE id = $1", [blockId]);
    if (!rows[0]) return fail("Eintrag gibt es nicht mehr");
    if (!rows[0].ended_at) return fail("Der Timer läuft noch, erst pausieren");
  }
  // Überschneidung mit anderen Abschnitten (ein laufender zählt bis jetzt)
  const { rows: clash } = await db().query(
    `SELECT title FROM focus_sessions WHERE ($3::int IS NULL OR id <> $3) AND started_at < $2 AND coalesce(ended_at, now()) > $1
     ORDER BY started_at LIMIT 1`,
    [start, end, blockId],
  );
  if (clash[0]) return fail(`Überschneidet sich mit „${(clash[0].title as string) || "Fokus"}“`);
  const taskId = id(input.taskId);
  const ctx = await context(taskId, id(input.projectId));
  const title = (input.title?.trim() || ctx.title).slice(0, 200);
  if (!title) return fail("Aufgabe oder Titel fehlt");
  const note = (input.note ?? "").slice(0, 2000);
  if (blockId) {
    await db().query(
      "UPDATE focus_sessions SET title = $2, task_id = $3, project_id = $4, area_id = $5, started_at = $6, ended_at = $7, note = $8 WHERE id = $1",
      [blockId, title, taskId, ctx.projectId, ctx.areaId, start, end, note],
    );
    return { ok: true, id: blockId };
  }
  const { rows } = await db().query(
    "INSERT INTO focus_sessions (title, task_id, project_id, area_id, started_at, ended_at, note, manual) VALUES ($1, $2, $3, $4, $5, $6, $7, true) RETURNING id",
    [title, taskId, ctx.projectId, ctx.areaId, start, end, note],
  );
  return { ok: true, id: rows[0].id as number };
}
