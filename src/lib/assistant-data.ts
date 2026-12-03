import "server-only";
import { db } from "./db";

// Datenzugriff für Claude im OS (Braindump, Journal, Notizen, Connector). Die Sitzung prüfen die Aufrufer.

export type ClaudeTask = {
  id: number;
  titel: string;
  status: string;
  faellig: string | null;
  prioritaet: number;
  projekt: string | null;
  bereich: string | null;
  notiz: string;
};

export async function openTasks(limit = 150): Promise<ClaudeTask[]> {
  const { rows } = await db().query(
    `SELECT t.id, t.title AS titel, c.name AS status, to_char(t.due_date, 'YYYY-MM-DD') AS faellig, t.priority AS prioritaet,
            p.title AS projekt, a.name AS bereich, left(t.notes, 200) AS notiz
     FROM tasks t JOIN board_columns c ON c.id = t.column_id
     LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN areas a ON a.id = t.area_id
     WHERE c.role IS DISTINCT FROM 'done'
     ORDER BY c.position, t.priority DESC, t.position LIMIT $1`,
    [limit],
  );
  return rows;
}

export async function projectAndAreaNames(): Promise<{ projekte: string[]; bereiche: string[] }> {
  const [p, a] = await Promise.all([
    db().query("SELECT title FROM projects WHERE status <> 'abgeschlossen' ORDER BY position, id"),
    db().query("SELECT name FROM areas ORDER BY position, id"),
  ]);
  return { projekte: p.rows.map((r) => r.title), bereiche: a.rows.map((r) => r.name) };
}

export type TaskInput = {
  title: string;
  notes?: string;
  due?: string | null;
  priority?: number;
  area?: string | null;
  project?: string | null;
  column?: "inbox" | "heute";
};

const ROLE = { inbox: "inbox", heute: "today", erledigt: "done" } as const;

function cleanDue(v: unknown): string | null {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

export async function createTaskFor(input: TaskInput, source: "chat" | "braindump" | "notiz" | "connector" | "journal"): Promise<{ id: number; title: string }> {
  const title = String(input.title ?? "").trim().slice(0, 300);
  if (!title) throw new Error("Titel fehlt");
  const role = ROLE[input.column === "heute" ? "heute" : "inbox"];
  const { rows } = await db().query(
    `INSERT INTO tasks (title, notes, column_id, position, due_date, priority, source, owner, project_id, area_id)
     SELECT $1, $2, c.id, COALESCE((SELECT max(position) FROM tasks WHERE column_id = c.id), 0) + 1, $3::date, $4, $5, 'ich',
            (SELECT id FROM projects WHERE $6 <> '' AND lower(title) = lower($6) LIMIT 1),
            (SELECT id FROM areas WHERE $7 <> '' AND lower(name) = lower($7) LIMIT 1)
     FROM board_columns c WHERE c.role = $8
     RETURNING id, title`,
    [
      title,
      String(input.notes ?? "").slice(0, 20000),
      cleanDue(input.due),
      Math.max(0, Math.min(3, Number(input.priority) || 0)),
      source,
      String(input.project ?? "").trim(),
      String(input.area ?? "").trim(),
      role,
    ],
  );
  if (!rows[0]) throw new Error("Spalte nicht gefunden");
  return rows[0];
}

export type TaskChange = {
  title?: string;
  notes?: string;
  due?: string | null;
  priority?: number;
  status?: "inbox" | "heute" | "erledigt";
};

export async function updateTaskFor(id: number, change: TaskChange): Promise<{ id: number; title: string; status: string }> {
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    values.push(v);
    sets.push(sql.replace("?", `$${values.length}`));
  };
  if (typeof change.title === "string" && change.title.trim()) add("title = ?", change.title.trim().slice(0, 300));
  if (typeof change.notes === "string") add("notes = ?", change.notes.slice(0, 20000));
  if ("due" in change) add("due_date = ?::date", cleanDue(change.due));
  if (change.priority !== undefined) add("priority = ?", Math.max(0, Math.min(3, Number(change.priority) || 0)));
  if (change.status && change.status in ROLE) {
    const role = ROLE[change.status];
    add("column_id = (SELECT id FROM board_columns WHERE role = ?)", role);
    sets.push(role === "done" ? "completed_at = now()" : "completed_at = NULL");
  }
  if (sets.length) {
    values.push(id);
    await db().query(`UPDATE tasks SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length}`, values);
  }
  const { rows } = await db().query(
    "SELECT t.id, t.title, c.name AS status FROM tasks t JOIN board_columns c ON c.id = t.column_id WHERE t.id = $1",
    [id],
  );
  if (!rows[0]) throw new Error(`Aufgabe ${id} gibt es nicht`);
  return rows[0];
}

export async function addVaultNote(title: string, content: string, source: "chat" | "braindump" | "notiz" | "connector" | "journal"): Promise<number> {
  const { rows } = await db().query("INSERT INTO vault_notes (title, content, source) VALUES ($1, $2, $3) RETURNING id", [
    title.trim().slice(0, 200) || "Notiz",
    content.slice(0, 50000),
    source,
  ]);
  return rows[0].id;
}
