import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { db } from "./db";

// Ereignisse, die das Hook-Skript auf dem Mac schickt (siehe hooks/mein-os-hook.mjs)
export type SessionEvent = {
  event: "SessionStart" | "UserPromptSubmit" | "Notification" | "Stop" | "SessionEnd";
  cliSessionId: string;
  localSessionId: string | null;
  title: string;
  cwd: string;
  scheduledTask: string | null;
  prompt: string; // nur als Ersatztitel, gekürzt
  message: string; // Text der Benachrichtigung
  stand: string; // Kurzfassung der letzten Antwort
  needsAction: string;
};

const EVENTS = new Set(["SessionStart", "UserPromptSubmit", "Notification", "Stop", "SessionEnd"]);

export function hookTokenValid(header: string | null): boolean {
  const expected = process.env.CLAUDE_HOOK_TOKEN;
  if (!expected || !header?.startsWith("Bearer ")) return false;
  const a = createHash("sha256").update(header.slice(7)).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Geplante Aufgaben (Routinen) laufen oft ohne Session-Datei der Desktop-App. Erkennbar sind sie dann am Prompt,
// der mit <scheduled-task name="…"> beginnt.
export function routineName(text: string): string | null {
  const t = text.trimStart();
  if (!t.startsWith("<scheduled-task")) return null;
  return t.match(/name="([^"]{1,100})"/)?.[1] ?? "geplante-aufgabe";
}

export function parseEvent(body: unknown): SessionEvent | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const event = str(b.event, 40);
  const cliSessionId = str(b.cliSessionId, 100);
  if (!EVENTS.has(event) || !/^[A-Za-z0-9_-]{8,100}$/.test(cliSessionId)) return null;
  const local = str(b.localSessionId, 100);
  const prompt = str(b.prompt, 300);
  const title = str(b.title, 200);
  return {
    event: event as SessionEvent["event"],
    cliSessionId,
    localSessionId: /^local_[A-Za-z0-9-]{8,90}$/.test(local) ? local : null,
    title,
    cwd: str(b.cwd, 500),
    scheduledTask: str(b.scheduledTask, 100) || routineName(prompt) || routineName(title),
    prompt,
    message: str(b.message, 500),
    stand: str(b.stand, 1500),
    needsAction: str(b.needsAction, 500),
  };
}

export const deepLink = (localId: string | null) => (localId ? `claude://claude.ai/epitaxy/${localId}` : "");

// Kartentitel: Titel der Session, sonst der Anfang der ersten Nachricht
function cardTitle(e: SessionEvent, fallback: string): string {
  const t = e.title || e.prompt.replace(/\s+/g, " ").slice(0, 90) || fallback;
  return t.length > 0 ? t : "Claude-Session";
}

async function columnId(c: PoolClient, role: "claude" | "review"): Promise<number> {
  const { rows } = await c.query("SELECT id FROM board_columns WHERE role = $1", [role]);
  if (rows[0]) return rows[0].id;
  const first = await c.query("SELECT id FROM board_columns ORDER BY position, id LIMIT 1");
  return first.rows[0].id;
}

async function moveTask(c: PoolClient, taskId: number, role: "claude" | "review") {
  const col = await columnId(c, role);
  await c.query(
    `UPDATE tasks SET column_id = $2, completed_at = NULL, updated_at = now(),
       position = CASE WHEN column_id = $2 THEN position
                       ELSE COALESCE((SELECT max(position) FROM tasks WHERE column_id = $2), 0) + 1 END
     WHERE id = $1`,
    [taskId, col],
  );
}

// Verarbeitet ein Ereignis: Session nachführen, Karte anlegen oder verschieben, Stand eintragen.
// Gibt zurück, ob die Session eine Routine ist (dann keine Karte und keine Push-Meldung).
export async function handleEvent(e: SessionEvent): Promise<{ routine: boolean }> {
  const c = await db().connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query(
      `INSERT INTO claude_sessions (cli_session_id, local_session_id, title, cwd, scheduled_task)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (cli_session_id) DO UPDATE SET
         local_session_id = COALESCE(EXCLUDED.local_session_id, claude_sessions.local_session_id),
         title = CASE WHEN EXCLUDED.title <> '' THEN EXCLUDED.title ELSE claude_sessions.title END,
         cwd = CASE WHEN EXCLUDED.cwd <> '' THEN EXCLUDED.cwd ELSE claude_sessions.cwd END,
         scheduled_task = COALESCE(EXCLUDED.scheduled_task, claude_sessions.scheduled_task),
         last_event_at = now()
       RETURNING task_id, auto_title, local_session_id, scheduled_task, title`,
      [e.cliSessionId, e.localSessionId, e.title, e.cwd, e.scheduledTask],
    );
    const s = rows[0] as { task_id: number | null; auto_title: string; local_session_id: string | null; scheduled_task: string | null; title: string };
    const isRoutine = !!s.scheduled_task;
    let taskId = s.task_id;

    // Routinen bekommen keine Karte (10.11.2026). Eine ältere Karte einer Routine fällt weg.
    if (isRoutine && taskId) {
      await c.query("DELETE FROM tasks WHERE id = $1 AND owner = 'claude' AND source = 'session'", [taskId]);
      await c.query("UPDATE claude_sessions SET task_id = NULL WHERE cli_session_id = $1", [e.cliSessionId]);
      taskId = null;
    }
    const wantsCard = !isRoutine && (e.event === "UserPromptSubmit" || e.event === "Stop" || e.event === "Notification");

    if (!taskId && wantsCard) {
      const title = cardTitle(e, s.title);
      const col = await columnId(c, e.event === "UserPromptSubmit" ? "claude" : "review");
      const ins = await c.query(
        `INSERT INTO tasks (title, column_id, position, owner, source, session_url)
         VALUES ($1, $2, COALESCE((SELECT max(position) FROM tasks WHERE column_id = $2), 0) + 1, 'claude', 'session', $3)
         RETURNING id`,
        [title, col, deepLink(s.local_session_id)],
      );
      taskId = ins.rows[0].id;
      await c.query("UPDATE claude_sessions SET task_id = $2, auto_title = $3 WHERE cli_session_id = $1", [e.cliSessionId, taskId, title]);
    } else if (taskId) {
      // Automatischen Titel nachziehen, solange du ihn nicht selbst geändert hat
      const title = cardTitle(e, s.title);
      if (e.title && title !== s.auto_title) {
        const upd = await c.query("UPDATE tasks SET title = $2 WHERE id = $1 AND title = $3", [taskId, title, s.auto_title]);
        if (upd.rowCount) await c.query("UPDATE claude_sessions SET auto_title = $2 WHERE cli_session_id = $1", [e.cliSessionId, title]);
      }
      if (s.local_session_id) {
        await c.query("UPDATE tasks SET session_url = $2 WHERE id = $1 AND session_url = ''", [taskId, deepLink(s.local_session_id)]);
      }
    }

    switch (e.event) {
      case "UserPromptSubmit":
        await c.query("UPDATE claude_sessions SET status = 'laeuft', ended_at = NULL WHERE cli_session_id = $1", [e.cliSessionId]);
        if (taskId) await moveTask(c, taskId, "claude");
        break;
      case "Notification": {
        const stand = `Claude wartet auf dich${e.message ? `: ${e.message}` : "."}`;
        await c.query("UPDATE claude_sessions SET status = 'wartet', needs_action = $2 WHERE cli_session_id = $1", [e.cliSessionId, e.message]);
        if (taskId) {
          await moveTask(c, taskId, "review");
          await c.query("UPDATE tasks SET stand = $2, stand_at = now() WHERE id = $1", [taskId, stand]);
        }
        break;
      }
      case "Stop":
        await c.query(
          "UPDATE claude_sessions SET status = 'fertig', stand = CASE WHEN $2 <> '' THEN $2 ELSE stand END, needs_action = $3 WHERE cli_session_id = $1",
          [e.cliSessionId, e.stand, e.needsAction],
        );
        if (taskId) {
          await moveTask(c, taskId, "review");
          if (e.stand) await c.query("UPDATE tasks SET stand = $2, stand_at = now() WHERE id = $1", [taskId, e.stand]);
        }
        break;
      case "SessionEnd":
        await c.query("UPDATE claude_sessions SET status = 'beendet', ended_at = now() WHERE cli_session_id = $1", [e.cliSessionId]);
        break;
      case "SessionStart":
        break;
    }
    await c.query("COMMIT");
    return { routine: isRoutine };
  } catch (err) {
    await c.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

export type SessionRow = {
  cliSessionId: string;
  title: string;
  cwd: string;
  status: "bereit" | "laeuft" | "wartet" | "fertig" | "beendet";
  stand: string;
  needsAction: string;
  scheduledTask: string | null;
  taskId: number | null;
  link: string;
  lastEventAt: string;
};

export async function listSessions(limit = 60): Promise<SessionRow[]> {
  const { rows } = await db().query(
    `SELECT cli_session_id, title, cwd, status, stand, needs_action, scheduled_task, task_id, local_session_id, last_event_at
     FROM claude_sessions WHERE status <> 'bereit' ORDER BY last_event_at DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    cliSessionId: r.cli_session_id,
    title: r.title,
    cwd: r.cwd,
    status: r.status,
    stand: r.stand,
    needsAction: r.needs_action,
    scheduledTask: r.scheduled_task,
    taskId: r.task_id,
    link: deepLink(r.local_session_id),
    lastEventAt: (r.last_event_at as Date).toISOString(),
  }));
}

export async function runningCount(): Promise<number> {
  const { rows } = await db().query(
    "SELECT count(*)::int AS n FROM claude_sessions WHERE status = 'laeuft' AND scheduled_task IS NULL AND last_event_at > now() - interval '3 hours'",
  );
  return rows[0]?.n ?? 0;
}
