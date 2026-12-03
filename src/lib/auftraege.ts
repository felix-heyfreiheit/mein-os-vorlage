import "server-only";
import { JOB_RUN_PREFIX, JOB_WAIT_TEXT } from "./auftraege-shared";
import { db } from "./db";
import { lastPing, linkSession, ping, whenSeen } from "./nachtschicht";
import { zoned } from "./zeit";

// Aufträge an Claude: Ziehst du eine Karte nach „Bei Claude“, startet dein Mac dafür sofort eine eigene Claude-Sitzung.
// Der Läufer (hooks/mein-os-nachtschicht.mjs) fragt alle 30 Sekunden GET /api/claude/auftraege, arbeitet bis zu drei
// Karten gleichzeitig ab und meldet Start, Ergebnis und den Chat in der Claude-App zurück.
// Nur dein eigenes Verschieben (Board, Detail, Tabelle, Connector) legt Aufträge an. Hooks und Nachtschicht schieben
// Karten über eigene Wege nach „Bei Claude“ und lösen deshalb nichts aus.

const WAIT_TEXT = JOB_WAIT_TEXT;
const QUIET_MS = 3 * 60_000; // so lange darf der Mac schweigen, bevor die Spalte warnt

const hhmm = (d: Date) => {
  const m = zoned(d).minutes;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

// Rolle der Spalte je Karte, vor und nach dem Verschieben abgefragt
export async function columnRoles(ids: number[]): Promise<Map<number, string | null>> {
  if (!ids.length) return new Map();
  const { rows } = await db().query(
    "SELECT t.id, c.role FROM tasks t JOIN board_columns c ON c.id = t.column_id WHERE t.id = ANY($1::int[])",
    [ids],
  );
  return new Map(rows.map((r) => [r.id as number, (r.role as string | null) ?? null]));
}

// Nach dem Verschieben: neu in „Bei Claude“ legt einen Auftrag an, raus aus „Bei Claude“ nimmt einen wartenden zurück.
// Einen laufenden Auftrag stoppt der Mac beim nächsten Nachfragen (siehe jobsForMac, cancel).
export async function afterMove(before: Map<number, string | null>): Promise<void> {
  const after = await columnRoles([...before.keys()]);
  for (const [id, was] of before) {
    const now = after.get(id) ?? null;
    if (now === "claude" && was !== "claude") await queueJob(id);
    else if (was === "claude" && now !== "claude") await dropWaiting(id);
  }
}

async function queueJob(taskId: number): Promise<void> {
  const { rows } = await db().query(
    `INSERT INTO claude_jobs (task_id, title, prev_stand)
     SELECT id, title, stand FROM tasks WHERE id = $1
     ON CONFLICT (task_id) WHERE status IN ('wartet', 'laeuft') DO NOTHING
     RETURNING id`,
    [taskId],
  );
  if (rows[0]) await db().query("UPDATE tasks SET stand = $2, stand_at = now() WHERE id = $1", [taskId, WAIT_TEXT]);
}

async function dropWaiting(taskId: number): Promise<void> {
  const { rows } = await db().query("DELETE FROM claude_jobs WHERE task_id = $1 AND status = 'wartet' RETURNING prev_stand", [taskId]);
  // alten Stand zurück, solange niemand anderes ihn inzwischen geändert hat
  if (rows[0]) await db().query("UPDATE tasks SET stand = $2 WHERE id = $1 AND stand = $3", [taskId, rows[0].prev_stand ?? "", WAIT_TEXT]);
}

export type JobTask = {
  jobId: number;
  id: number;
  title: string;
  notes: string;
  checklist: { text: string; done: boolean }[];
  project: string | null;
  area: string | null;
  stand: string; // Stand vor dem Auftrag
  dueDate: string | null;
  previous: string[]; // frühere Chats dieser Karte (CLI-Sitzungen), neueste zuerst
};

// Für den Mac: wartende Aufträge, zu stoppende (Karte aus „Bei Claude“ gezogen oder gelöscht), laufende und Chats,
// die noch nicht in der Claude-App liegen. Meldet den Mac dabei als erreichbar (gleicher Zeitstempel wie die Nachtschicht).
export async function jobsForMac(): Promise<{
  waiting: JobTask[];
  cancel: number[];
  running: number[];
  unlinked: { jobId: number; taskId: number; sessionId: string }[];
}> {
  await ping();
  // Wartende Aufträge, deren Karte inzwischen woanders liegt (z. B. vom Hook verschoben), fallen weg
  const gone = await db().query(
    `DELETE FROM claude_jobs j WHERE j.status = 'wartet'
       AND NOT EXISTS (SELECT 1 FROM tasks t JOIN board_columns c ON c.id = t.column_id WHERE t.id = j.task_id AND c.role = 'claude')
     RETURNING j.task_id, j.prev_stand`,
  );
  for (const r of gone.rows) {
    if (r.task_id) await db().query("UPDATE tasks SET stand = $2 WHERE id = $1 AND stand = $3", [r.task_id, r.prev_stand ?? "", WAIT_TEXT]);
  }

  const [waiting, open, unlinked] = await Promise.all([
    db().query(
      `SELECT j.id AS job_id, t.id, t.title, t.notes, t.checklist, j.prev_stand, to_char(t.due_date, 'YYYY-MM-DD') AS due_date,
              p.title AS project, a.name AS area,
              ARRAY(
                SELECT x.s FROM (
                  SELECT cli_session_id AS s, last_event_at AS at FROM claude_sessions WHERE task_id = t.id
                  UNION ALL
                  SELECT details->>'sessionId', started_at FROM night_items WHERE task_id = t.id AND coalesce(details->>'sessionId', '') <> ''
                  UNION ALL
                  SELECT session_id, started_at FROM claude_jobs WHERE task_id = t.id AND session_id IS NOT NULL AND id <> j.id
                ) x WHERE x.s IS NOT NULL GROUP BY x.s ORDER BY max(x.at) DESC NULLS LAST LIMIT 3
              ) AS previous
       FROM claude_jobs j JOIN tasks t ON t.id = j.task_id
       LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN areas a ON a.id = t.area_id
       WHERE j.status = 'wartet' ORDER BY j.created_at, j.id`,
    ),
    db().query(
      `SELECT j.id, EXISTS (SELECT 1 FROM tasks t JOIN board_columns c ON c.id = t.column_id WHERE t.id = j.task_id AND c.role = 'claude') AS here
       FROM claude_jobs j WHERE j.status = 'laeuft'`,
    ),
    db().query(
      `SELECT id, task_id, session_id FROM claude_jobs
       WHERE status NOT IN ('wartet', 'laeuft') AND session_id IS NOT NULL AND linked_at IS NULL AND task_id IS NOT NULL
         AND ended_at > now() - interval '3 days'
       ORDER BY id`,
    ),
  ]);
  return {
    waiting: waiting.rows.map((r) => ({
      jobId: r.job_id,
      id: r.id,
      title: r.title,
      notes: r.notes ?? "",
      checklist: Array.isArray(r.checklist) ? r.checklist.map((i: { text: string; done: boolean }) => ({ text: i.text, done: !!i.done })) : [],
      project: r.project,
      area: r.area,
      stand: r.prev_stand ?? "",
      dueDate: r.due_date,
      previous: (r.previous as string[] | null) ?? [],
    })),
    cancel: open.rows.filter((r) => !r.here).map((r) => r.id as number),
    running: open.rows.map((r) => r.id as number),
    unlinked: unlinked.rows.map((r) => ({ jobId: r.id, taskId: r.task_id, sessionId: r.session_id })),
  };
}

// Der Mac übernimmt einen Auftrag. Gelingt nur einmal (zwei Läufer greifen nie dieselbe Karte).
export async function claimJob(jobId: number, sessionId: string): Promise<boolean> {
  const { rows } = await db().query(
    `UPDATE claude_jobs j SET status = 'laeuft', started_at = now(), session_id = $2
     WHERE j.id = $1 AND j.status = 'wartet'
       AND EXISTS (SELECT 1 FROM tasks t JOIN board_columns c ON c.id = t.column_id WHERE t.id = j.task_id AND c.role = 'claude')
     RETURNING j.task_id, j.started_at`,
    [jobId, sessionId],
  );
  if (!rows[0]) return false;
  await db().query("UPDATE tasks SET stand = $2, stand_at = now() WHERE id = $1", [
    rows[0].task_id,
    `${JOB_RUN_PREFIX} (seit ${hhmm(rows[0].started_at as Date)}).`,
  ]);
  return true;
}

export type JobStatus = "fertig" | "braucht_dich" | "fehler" | "abgebrochen";
export const JOB_STATUS = new Set<JobStatus>(["fertig", "braucht_dich", "fehler", "abgebrochen"]);

// Ergebnis eintragen. Liegt die Karte noch in „Bei Claude“, wandert sie nach „Freigabe nötig“.
// Hast du sie während des Laufs woanders hingezogen, bleibt sie dort.
export async function finishJob(jobId: number, status: JobStatus, summary: string, details: unknown): Promise<void> {
  const c = await db().connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query(
      `UPDATE claude_jobs SET status = $2, summary = $3, details = $4, ended_at = now()
       WHERE id = $1 AND status = 'laeuft' RETURNING task_id`,
      [jobId, status, summary.slice(0, 4000), JSON.stringify(details ?? {})],
    );
    const taskId: number | null = rows[0]?.task_id ?? null;
    if (taskId) {
      await c.query(
        `UPDATE tasks SET stand = $2, stand_at = now(), updated_at = now(),
           column_id = CASE WHEN (SELECT role FROM board_columns WHERE id = tasks.column_id) = 'claude'
                            THEN (SELECT id FROM board_columns WHERE role = 'review') ELSE column_id END,
           position = CASE WHEN (SELECT role FROM board_columns WHERE id = tasks.column_id) = 'claude'
                           THEN coalesce((SELECT max(t2.position) FROM tasks t2 JOIN board_columns c2 ON c2.id = t2.column_id WHERE c2.role = 'review'), 0) + 1
                           ELSE position END
         WHERE id = $1`,
        [taskId, summary.slice(0, 4000)],
      );
    }
    await c.query("COMMIT");
  } catch (err) {
    await c.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

// Chat des Auftrags liegt jetzt in der Claude-App: Karte verknüpfen (Knopf „Session“, Hooks bewegen genau diese Karte)
export async function linkJob(jobId: number, cliSessionId: string, localSessionId: string): Promise<void> {
  const { rows } = await db().query("SELECT task_id FROM claude_jobs WHERE id = $1 AND session_id = $2", [jobId, cliSessionId]);
  if (!rows[0]) return;
  if (rows[0].task_id) await linkSession(rows[0].task_id, cliSessionId, localSessionId);
  await db().query("UPDATE claude_jobs SET linked_at = now() WHERE id = $1", [jobId]);
}

// Kopf der Spalte „Bei Claude“: Warnung, wenn Aufträge warten und der Mac schweigt
export async function claudeColumnHint(now = new Date()): Promise<string | null> {
  const [{ rows }, seen] = await Promise.all([
    db().query("SELECT count(*)::int AS n, min(created_at) AS since FROM claude_jobs WHERE status = 'wartet'"),
    lastPing(),
  ]);
  const n: number = rows[0]?.n ?? 0;
  if (!n) return null;
  const waitedLong = now.getTime() - (rows[0].since as Date).getTime() > 90_000;
  const quiet = !seen || now.getTime() - new Date(seen).getTime() > QUIET_MS;
  if (!waitedLong || !quiet) return null;
  const cards = n === 1 ? "1 Karte wartet" : `${n} Karten warten`;
  const mac = seen ? `Dein Mac hat sich zuletzt ${whenSeen(seen, now)} gemeldet` : "Dein Mac hat sich noch nie gemeldet";
  return `${cards}. ${mac}. Ist er an und wach?`;
}
