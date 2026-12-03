import "server-only";
import type { PoolClient } from "pg";
import { db } from "./db";
import { addDays } from "./format";
import { getSetting, setSetting } from "./settings";
import { fromZoned, zoned } from "./zeit";

// Nachtschicht: Karten aus der Spalte „Nachtschicht“ arbeitet Claude nachts auf deinem Mac ab.
// Der Mac fragt alle paar Minuten nach (GET /api/nachtschicht), das OS sagt, ob die Schicht dran ist.

export type NightSettings = { on: boolean; time: string; max: number };
const DEFAULTS: NightSettings = { on: true, time: "00:30", max: 6 };
const WINDOW_HOURS = 5; // so lange nach der Startzeit darf die Schicht noch beginnen

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

export async function nightSettings(): Promise<NightSettings> {
  const s = await getSetting<Partial<NightSettings>>("nachtschicht", {});
  return { ...DEFAULTS, ...s };
}

export async function saveNightSettings(s: NightSettings): Promise<void> {
  await setSetting("nachtschicht", s);
}

// „Jetzt starten“: der Mac beginnt beim nächsten Nachfragen
export async function triggerNight(): Promise<void> {
  await setSetting("nachtschicht_trigger", new Date().toISOString());
}

export type NightTask = {
  id: number;
  title: string;
  notes: string;
  checklist: { text: string; done: boolean }[];
  project: string | null;
  area: string | null;
  stand: string;
  dueDate: string | null;
  sessionId: string | null; // Chat aus einer früheren Schicht: wird fortgesetzt
};

export async function nightQueue(): Promise<NightTask[]> {
  const { rows } = await db().query(
    `SELECT t.id, t.title, t.notes, t.checklist, t.stand, to_char(t.due_date, 'YYYY-MM-DD') AS due_date, p.title AS project, a.name AS area,
            (SELECT i.details->>'sessionId' FROM night_items i WHERE i.task_id = t.id AND coalesce(i.details->>'sessionId', '') <> ''
             ORDER BY i.id DESC LIMIT 1) AS session_id
     FROM tasks t JOIN board_columns c ON c.id = t.column_id
     LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN areas a ON a.id = t.area_id
     WHERE c.role = 'night'
     -- gleiche Reihenfolge wie im Board (sortKanban in src/lib/board-sort.ts)
     ORDER BY CASE WHEN c.sort = 'prio' THEN t.priority END DESC NULLS LAST,
              CASE WHEN c.sort = 'faellig' THEN coalesce(t.due_date, '9999-12-31'::date) END,
              CASE WHEN c.sort = 'faellig' THEN t.priority END DESC NULLS LAST,
              CASE WHEN c.sort = 'neu' THEN coalesce(t.completed_at, t.created_at) END DESC NULLS LAST,
              t.position, t.id`,
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    notes: r.notes ?? "",
    checklist: Array.isArray(r.checklist) ? r.checklist.map((i: { text: string; done: boolean }) => ({ text: i.text, done: !!i.done })) : [],
    project: r.project,
    area: r.area,
    stand: r.stand ?? "",
    dueDate: r.due_date,
    sessionId: r.session_id ?? null,
  }));
}

// Ist die Schicht jetzt dran? Entweder per Hand ausgelöst oder im Zeitfenster ab der Startzeit, wenn heute Nacht noch kein Lauf war.
export async function nightDue(now = new Date()): Promise<{ due: boolean; reason: "hand" | "zeit" | null; next: string; soon: boolean }> {
  const s = await nightSettings();
  const trigger = await getSetting<string | null>("nachtschicht_trigger", null);
  const { rows } = await db().query("SELECT max(started_at) AS last FROM night_runs");
  const last: Date | null = rows[0]?.last ?? null;

  const z = zoned(now);
  const m = toMin(s.time);
  const windowStart = z.minutes >= m ? fromZoned(z.date, m) : fromZoned(addDays(z.date, -1), m);
  const nextStart = z.minutes >= m ? fromZoned(addDays(z.date, 1), m) : fromZoned(z.date, m);
  const soon = s.on && nextStart.getTime() - now.getTime() < 20 * 60_000;

  if (trigger && (!last || last < new Date(trigger))) return { due: true, reason: "hand", next: nextStart.toISOString(), soon };
  if (!s.on) return { due: false, reason: null, next: nextStart.toISOString(), soon: false };
  const inWindow = now.getTime() - windowStart.getTime() < WINDOW_HOURS * 3600_000;
  const ranTonight = !!last && last >= windowStart;
  return { due: inWindow && !ranTonight, reason: inWindow && !ranTonight ? "zeit" : null, next: nextStart.toISOString(), soon };
}

// Hätte die Schicht laufen sollen, ist aber nicht gestartet? Für den Kopf der Spalte im Board und den Morgen-Push.
// hand: „Jetzt starten“ liegt über 10 Minuten zurück und der Mac hat sich seitdem nicht gemeldet.
// verpasst: Karten lagen schon zur Startzeit bereit, und seit der Startzeit lief keine Schicht.
export type NightStall = { kind: "hand" | "verpasst"; waiting: number; seen: string | null };

export async function nightStall(now = new Date()): Promise<NightStall | null> {
  const s = await nightSettings();
  const [trigger, seen, runs] = await Promise.all([
    getSetting<string | null>("nachtschicht_trigger", null),
    lastPing(),
    db().query("SELECT max(started_at) AS last FROM night_runs"),
  ]);
  const last: Date | null = runs.rows[0]?.last ?? null;
  const t = now.getTime();
  const quiet = !seen || t - new Date(seen).getTime() > 10 * 60_000;

  const z = zoned(now);
  const m = toMin(s.time);
  const windowStart = z.minutes >= m ? fromZoned(z.date, m) : fromZoned(addDays(z.date, -1), m);
  const { rows } = await db().query(
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE t.updated_at < $1)::int AS before
     FROM tasks t JOIN board_columns c ON c.id = t.column_id WHERE c.role = 'night'`,
    [windowStart],
  );
  const waiting: number = rows[0]?.n ?? 0;
  if (!waiting) return null;

  const sinceStart = t - windowStart.getTime();
  if (s.on && rows[0].before > 0 && sinceStart > 15 * 60_000 && sinceStart < 14 * 3600_000 && (!last || last < windowStart)) {
    return { kind: "verpasst", waiting, seen };
  }
  if (trigger && (!last || last < new Date(trigger)) && t - new Date(trigger).getTime() > 10 * 60_000 && quiet) {
    return { kind: "hand", waiting, seen };
  }
  return null;
}

// „heute um 22:52“, „gestern um 22:52“ oder „am 9.11. um 22:52“ in deiner Zeitzone
export function whenSeen(iso: string, now: Date): string {
  const a = zoned(new Date(iso));
  const b = zoned(now);
  const time = `${String(Math.floor(a.minutes / 60)).padStart(2, "0")}:${String(a.minutes % 60).padStart(2, "0")}`;
  if (a.date === b.date) return `heute um ${time}`;
  if (a.date === addDays(b.date, -1)) return `gestern um ${time}`;
  const [, mm, dd] = a.date.split("-").map(Number);
  return `am ${dd}.${mm}. um ${time}`;
}

export function stallText(st: NightStall, now = new Date()): string {
  const cards = st.waiting === 1 ? "1 Karte wartet" : `${st.waiting} Karten warten`;
  const mac = st.seen ? `Dein Mac hat sich zuletzt ${whenSeen(st.seen, now)} gemeldet` : "Dein Mac hat sich noch nie gemeldet";
  return st.kind === "hand"
    ? `Noch nicht gestartet. ${mac}. Ist er an und wach?`
    : `Heute Nacht lief keine Schicht, ${cards}. ${mac}.`;
}

async function moveTo(c: PoolClient, taskId: number, role: "claude" | "review") {
  await c.query(
    `UPDATE tasks SET column_id = (SELECT id FROM board_columns WHERE role = $2), completed_at = NULL, updated_at = now(),
       position = coalesce((SELECT max(position) FROM tasks WHERE column_id = (SELECT id FROM board_columns WHERE role = $2)), 0) + 1
     WHERE id = $1`,
    [taskId, role],
  );
}

export async function startRun(trigger: string): Promise<number> {
  await setSetting("nachtschicht_problem", null);
  const { rows } = await db().query("INSERT INTO night_runs (trigger) VALUES ($1) RETURNING id", [trigger === "hand" ? "hand" : "zeit"]);
  return rows[0].id;
}

export type ItemUpdate = { runId: number; taskId: number; status: "laeuft" | "fertig" | "braucht_dich" | "fehler"; summary: string; details: unknown };

export async function updateItem(u: ItemUpdate): Promise<void> {
  const c = await db().connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query("SELECT title FROM tasks WHERE id = $1", [u.taskId]);
    const title = rows[0]?.title ?? "";
    await c.query(
      `INSERT INTO night_items (run_id, task_id, title, status, summary, details, ended_at)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $4 = 'laeuft' THEN NULL ELSE now() END)
       ON CONFLICT (run_id, task_id) DO UPDATE SET status = EXCLUDED.status, summary = EXCLUDED.summary, details = EXCLUDED.details, ended_at = EXCLUDED.ended_at`,
      [u.runId, u.taskId, title, u.status, u.summary, JSON.stringify(u.details ?? {})],
    );
    if (rows[0]) {
      if (u.status === "laeuft") {
        await moveTo(c, u.taskId, "claude");
        await c.query("UPDATE tasks SET stand = $2, stand_at = now() WHERE id = $1", [u.taskId, "Nachtschicht: Claude arbeitet gerade daran."]);
      } else {
        await moveTo(c, u.taskId, "review");
        await c.query("UPDATE tasks SET stand = $2, stand_at = now() WHERE id = $1", [u.taskId, u.summary.slice(0, 4000)]);
      }
    }
    await c.query("COMMIT");
  } catch (err) {
    await c.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

export async function finishRun(runId: number): Promise<void> {
  await db().query(
    `UPDATE night_runs r SET ended_at = now(),
       total = (SELECT count(*) FROM night_items WHERE run_id = r.id),
       fertig = (SELECT count(*) FROM night_items WHERE run_id = r.id AND status = 'fertig'),
       braucht_dich = (SELECT count(*) FROM night_items WHERE run_id = r.id AND status = 'braucht_dich'),
       fehler = (SELECT count(*) FROM night_items WHERE run_id = r.id AND status IN ('fehler', 'laeuft'))
     WHERE id = $1`,
    [runId],
  );
}

export type NightRun = {
  id: number;
  startedAt: string;
  endedAt: string | null;
  trigger: string;
  total: number;
  fertig: number;
  brauchtDich: number;
  fehler: number;
  items: { taskId: number | null; title: string; status: string; summary: string }[];
};

export async function lastRun(): Promise<NightRun | null> {
  const { rows } = await db().query("SELECT * FROM night_runs WHERE trigger <> 'problem' ORDER BY started_at DESC LIMIT 1");
  if (!rows[0]) return null;
  const r = rows[0];
  const { rows: items } = await db().query("SELECT task_id, title, status, summary FROM night_items WHERE run_id = $1 ORDER BY id", [r.id]);
  return {
    id: r.id,
    startedAt: (r.started_at as Date).toISOString(),
    endedAt: r.ended_at ? (r.ended_at as Date).toISOString() : null,
    trigger: r.trigger,
    total: r.total,
    fertig: r.fertig,
    brauchtDich: r.braucht_dich,
    fehler: r.fehler,
    items: items.map((i) => ({ taskId: i.task_id, title: i.title, status: i.status, summary: i.summary })),
  };
}

// Für den Morgen-Push: Ergebnis der letzten Nacht in einem Satz
export async function nightSummary(): Promise<string> {
  const { rows } = await db().query(
    "SELECT total, fertig, braucht_dich, fehler FROM night_runs WHERE ended_at > now() - interval '14 hours' AND total > 0 ORDER BY ended_at DESC LIMIT 1",
  );
  const r = rows[0];
  const stall = await nightStall();
  const missed = stall?.kind === "verpasst" ? stallText(stall) : "";
  if (!r) {
    const p = await nightProblem();
    if (p && Date.now() - new Date(p.at).getTime() < 14 * 3600_000) return `Nachtschicht konnte nicht starten: ${p.text}`;
    return missed;
  }
  const parts = [`Nachtschicht: ${r.fertig} von ${r.total} fertig`];
  if (r.braucht_dich) parts.push(`${r.braucht_dich} ${r.braucht_dich === 1 ? "braucht" : "brauchen"} dich`);
  if (r.fehler) parts.push(`${r.fehler} abgebrochen`);
  return missed ? `${parts.join(", ")}. ${missed}` : parts.join(", ");
}

// Konnte die Schicht nicht starten (z. B. Claude-CLI abgemeldet): merken für Einstellungen und Morgen-Push
export async function setProblem(text: string): Promise<void> {
  await setSetting("nachtschicht_problem", { at: new Date().toISOString(), text: text.slice(0, 300) });
  // als erledigt zählen, damit der Mac es nicht alle 5 Minuten neu versucht
  await db().query("INSERT INTO night_runs (trigger, ended_at) VALUES ('problem', now())");
  await setSetting("nachtschicht_trigger", null);
}
export async function nightProblem(): Promise<{ at: string; text: string } | null> {
  return getSetting<{ at: string; text: string } | null>("nachtschicht_problem", null);
}

// Chat einer Karte mit der Karte verknüpfen: Knopf „Session“ öffnet ihn in der Claude-App, und schreibst du dort
// weiter, bewegen die Hooks genau diese Karte (claude_sessions.task_id).
export async function linkSession(taskId: number, cliSessionId: string, localSessionId: string): Promise<void> {
  const link = `claude://claude.ai/epitaxy/${localSessionId}`;
  const { rows } = await db().query("SELECT title FROM tasks WHERE id = $1", [taskId]);
  if (!rows[0]) return;
  await db().query("UPDATE tasks SET session_url = $2 WHERE id = $1", [taskId, link]);
  await db().query(
    // auto_title leer: der Kartentitel bleibt, auch wenn der Chat in der App anders heißt
    `INSERT INTO claude_sessions (cli_session_id, local_session_id, title, task_id, auto_title, status)
     VALUES ($1, $2, $3, $4, '', 'fertig')
     ON CONFLICT (cli_session_id) DO UPDATE SET local_session_id = EXCLUDED.local_session_id, task_id = EXCLUDED.task_id`,
    [cliSessionId, localSessionId, rows[0].title, taskId],
  );
}

// Fertige Nachtschicht-Karten der letzten Tage, deren Chat noch nicht in der App liegt
export async function unlinkedItems(): Promise<{ taskId: number; sessionId: string; title: string }[]> {
  const { rows } = await db().query(
    `SELECT DISTINCT ON (i.task_id) i.task_id, i.details->>'sessionId' AS session_id, t.title
     FROM night_items i JOIN tasks t ON t.id = i.task_id
     WHERE i.status <> 'laeuft' AND i.started_at > now() - interval '3 days' AND coalesce(i.details->>'sessionId', '') <> ''
       AND coalesce(t.session_url, '') = ''
     ORDER BY i.task_id, i.id DESC`,
  );
  return rows.map((r) => ({ taskId: r.task_id, sessionId: r.session_id, title: r.title }));
}

export async function lastPing(): Promise<string | null> {
  return getSetting<string | null>("nachtschicht_ping", null);
}
export async function ping(): Promise<void> {
  await setSetting("nachtschicht_ping", new Date().toISOString());
}
