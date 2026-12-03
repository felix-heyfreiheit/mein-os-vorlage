"use server";

import { db } from "@/lib/db";
import { afterMove, columnRoles } from "@/lib/auftraege";
import { hasSession } from "@/lib/auth";
import { listColumns, listTasks, mapProject, mapTask, TASK_COLUMNS } from "@/lib/data";
import { isColor } from "@/lib/farben";
import { isColumnSort, type ChecklistItem, type Column, type ColumnRole, type ColumnSort, type Owner, type Project, type ProjectStatus, type Task } from "@/lib/types";

// Jede Aktion prüft die Sitzung selbst: Server Actions sind von außen aufrufbar.
async function requireSession() {
  if (!(await hasSession())) throw new Error("Nicht angemeldet");
}

const OWNERS: Owner[] = ["ich", "claude", "partner"];
const STATUSES: ProjectStatus[] = ["aktiv", "pausiert", "abgeschlossen"];

function cleanText(v: unknown, max: number, field: string, required = false): string {
  if (typeof v !== "string") throw new Error(`${field}: ungültig`);
  const s = v.trim().slice(0, max);
  if (required && !s) throw new Error(`${field} fehlt`);
  return s;
}
function cleanId(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new Error("Ungültige Auswahl");
  return n;
}
function cleanDate(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error("Ungültiges Datum");
  return v;
}
function cleanChecklist(v: unknown): ChecklistItem[] {
  if (!Array.isArray(v)) throw new Error("Checkliste ungültig");
  return v.slice(0, 100).map((i) => ({
    id: String(i?.id ?? "").slice(0, 40) || crypto.randomUUID(),
    text: String(i?.text ?? "").slice(0, 300),
    done: !!i?.done,
  }));
}

async function readTask(id: number): Promise<Task> {
  const { rows } = await db().query(`SELECT ${TASK_COLUMNS} FROM tasks t WHERE t.id = $1`, [id]);
  if (!rows[0]) throw new Error("Task nicht gefunden");
  return mapTask(rows[0]);
}

async function columnByRole(role: ColumnRole): Promise<number> {
  const { rows } = await db().query("SELECT id FROM board_columns WHERE role = $1", [role]);
  if (rows[0]) return rows[0].id;
  const first = await db().query("SELECT id FROM board_columns ORDER BY position, id LIMIT 1");
  return first.rows[0].id;
}

// ---------- Tasks ----------

export type NewTask = {
  title: string;
  columnId?: number | null;
  areaId?: number | null;
  projectId?: number | null;
  dueDate?: string | null;
  priority?: number;
};

export async function createTask(input: NewTask): Promise<Task> {
  await requireSession();
  const title = cleanText(input.title, 300, "Titel", true);
  const columnId = cleanId(input.columnId) ?? (await columnByRole("inbox"));
  const priority = Math.max(0, Math.min(3, Number(input.priority ?? 0) || 0));
  const { rows } = await db().query(
    `INSERT INTO tasks (title, column_id, position, area_id, project_id, due_date, priority, completed_at)
     VALUES ($1, $2, COALESCE((SELECT max(position) FROM tasks WHERE column_id = $2), 0) + 1, $3, $4, $5, $6,
             CASE WHEN (SELECT role FROM board_columns WHERE id = $2) = 'done' THEN now() END)
     RETURNING id`,
    [title, columnId, cleanId(input.areaId), cleanId(input.projectId), cleanDate(input.dueDate), priority],
  );
  return readTask(rows[0].id);
}

export type TaskPatch = Partial<
  Pick<
    Task,
    "title" | "notes" | "columnId" | "position" | "areaId" | "projectId" | "dueDate" | "priority" | "owner" | "checklist" | "sessionUrl" | "videoId"
  >
>;

function patchToSql(patch: TaskPatch): { sets: string[]; values: unknown[] } {
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (col: string, v: unknown) => {
    values.push(v);
    sets.push(`${col} = $${values.length}`);
  };
  if ("title" in patch) add("title", cleanText(patch.title, 300, "Titel", true));
  if ("notes" in patch) add("notes", typeof patch.notes === "string" ? patch.notes.slice(0, 20000) : "");
  if ("columnId" in patch) {
    const id = cleanId(patch.columnId);
    if (!id) throw new Error("Spalte fehlt");
    add("column_id", id);
    // erledigt-Zeitpunkt folgt der Rolle der Spalte
    sets.push(
      `completed_at = CASE WHEN (SELECT role FROM board_columns WHERE id = $${values.length}) = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END`,
    );
  }
  if ("position" in patch) {
    const p = Number(patch.position);
    if (!Number.isFinite(p)) throw new Error("Position ungültig");
    add("position", p);
  }
  if ("areaId" in patch) add("area_id", cleanId(patch.areaId));
  if ("projectId" in patch) add("project_id", cleanId(patch.projectId));
  if ("videoId" in patch) add("video_id", cleanId(patch.videoId));
  if ("dueDate" in patch) add("due_date", cleanDate(patch.dueDate));
  if ("priority" in patch) add("priority", Math.max(0, Math.min(3, Number(patch.priority) || 0)));
  if ("owner" in patch) {
    if (!OWNERS.includes(patch.owner as Owner)) throw new Error("Verantwortlich ungültig");
    add("owner", patch.owner);
  }
  if ("checklist" in patch) add("checklist", JSON.stringify(cleanChecklist(patch.checklist)));
  if ("sessionUrl" in patch) {
    const url = cleanText(patch.sessionUrl ?? "", 500, "Link");
    if (url && !/^(https?:\/\/|claude:\/\/)/.test(url)) throw new Error("Der Link muss mit https:// oder claude:// beginnen");
    add("session_url", url);
  }
  return { sets, values };
}

export async function updateTask(id: number, patch: TaskPatch): Promise<Task> {
  await requireSession();
  const taskId = cleanId(id);
  if (!taskId) throw new Error("Task fehlt");
  const { sets, values } = patchToSql(patch);
  if (sets.length) {
    const before = "columnId" in patch ? await columnRoles([taskId]) : null;
    values.push(taskId);
    await db().query(`UPDATE tasks SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length}`, values);
    if (before) await afterMove(before); // nach „Bei Claude“ gezogen: Claude fängt auf dem Mac sofort an
  }
  return readTask(taskId);
}

// Sammeländerung aus der Tabelle: nur Spalte, Bereich, Projekt, Priorität, Verantwortlich.
export async function bulkUpdateTasks(ids: number[], patch: TaskPatch): Promise<Task[]> {
  await requireSession();
  const clean = ids.map(cleanId).filter((n): n is number => !!n).slice(0, 500);
  if (!clean.length) return [];
  const allowed: TaskPatch = {};
  for (const k of ["columnId", "areaId", "projectId", "priority", "owner"] as const) {
    if (k in patch) Object.assign(allowed, { [k]: patch[k] });
  }
  const { sets, values } = patchToSql(allowed);
  if (sets.length) {
    const before = "columnId" in allowed ? await columnRoles(clean) : null;
    values.push(clean);
    await db().query(`UPDATE tasks SET ${sets.join(", ")}, updated_at = now() WHERE id = ANY($${values.length}::int[])`, values);
    if (before) await afterMove(before);
  }
  const { rows } = await db().query(`SELECT ${TASK_COLUMNS} FROM tasks t WHERE t.id = ANY($1::int[])`, [clean]);
  return rows.map(mapTask);
}

// Reihenfolge eines Tages in „Planen“ (23.11.2026): ids in der gewünschten Reihenfolge
export async function setPlanOrder(ids: number[]): Promise<void> {
  await requireSession();
  const clean = ids.map(cleanId).filter((n): n is number => !!n).slice(0, 300);
  if (!clean.length) return;
  await db().query(
    "UPDATE tasks t SET plan_order = x.ord FROM unnest($1::int[]) WITH ORDINALITY AS x(id, ord) WHERE t.id = x.id",
    [clean],
  );
}

// Aktueller Stand einzelner Karten, z. B. solange Claude an einer Karte aus „Bei Claude“ arbeitet
export async function readTasks(ids: number[]): Promise<Task[]> {
  await requireSession();
  const clean = ids.map(cleanId).filter((n): n is number => !!n).slice(0, 50);
  if (!clean.length) return [];
  const { rows } = await db().query(`SELECT ${TASK_COLUMNS} FROM tasks t WHERE t.id = ANY($1::int[])`, [clean]);
  return rows.map(mapTask);
}

// Ganzes Board für den Echtzeit-Abgleich (Karte 99): nach jeder Live-Meldung und beim Öffnen aus dem Speicher
export async function readBoard(): Promise<{ columns: Column[]; tasks: Task[] }> {
  await requireSession();
  const [columns, tasks] = await Promise.all([listColumns(), listTasks()]);
  return { columns, tasks };
}

export async function deleteTasks(ids: number[]): Promise<void> {
  await requireSession();
  const clean = ids.map(cleanId).filter((n): n is number => !!n).slice(0, 500);
  if (clean.length) await db().query("DELETE FROM tasks WHERE id = ANY($1::int[])", [clean]);
}

// Haken auf der Startseite: in die Erledigt-Spalte oder zurück in „Heute“.
export async function setTaskDone(id: number, done: boolean): Promise<Task> {
  await requireSession();
  const col = await columnByRole(done ? "done" : "today");
  return updateTask(id, { columnId: col });
}

// ---------- Spalten ----------

function cleanColor(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (!isColor(v)) throw new Error("Unbekannte Farbe");
  return v.toLowerCase();
}

function mapColumn(r: { id: number; name: string; role: ColumnRole | null; position: number; color: string | null; sort: string }): Column {
  return { id: r.id, name: r.name, role: r.role, position: Number(r.position), color: r.color ?? null, sort: isColumnSort(r.sort) ? r.sort : "prio" };
}

export async function createColumn(name: string): Promise<Column> {
  await requireSession();
  const { rows } = await db().query(
    `INSERT INTO board_columns (name, position)
     VALUES ($1, COALESCE((SELECT max(position) FROM board_columns), 0) + 1) RETURNING id, name, role, position, color, sort`,
    [cleanText(name, 40, "Name", true)],
  );
  return mapColumn(rows[0]);
}

// Reihenfolge der Karten je Sortierung, wie sortColumn in src/lib/board-sort.ts
const SORT_SQL: Record<ColumnSort, string> = {
  prio: "priority DESC, position, id",
  faellig: "coalesce(due_date, '9999-12-31'::date), priority DESC, position, id",
  neu: "coalesce(completed_at, created_at) DESC, position, id",
  manuell: "position, id",
};

export async function updateColumn(id: number, patch: { name?: string; position?: number; color?: string | null; sort?: ColumnSort }): Promise<Column> {
  await requireSession();
  const colId = cleanId(id);
  if ("name" in patch) await db().query("UPDATE board_columns SET name = $1 WHERE id = $2", [cleanText(patch.name, 40, "Name", true), colId]);
  if ("position" in patch && Number.isFinite(Number(patch.position))) {
    await db().query("UPDATE board_columns SET position = $1 WHERE id = $2", [Number(patch.position), colId]);
  }
  if ("color" in patch) await db().query("UPDATE board_columns SET color = $1 WHERE id = $2", [cleanColor(patch.color), colId]);
  if ("sort" in patch) {
    if (!isColumnSort(patch.sort)) throw new Error("Unbekannte Sortierung");
    const prev = await db().query("SELECT sort FROM board_columns WHERE id = $1", [colId]);
    await db().query("UPDATE board_columns SET sort = $1 WHERE id = $2", [patch.sort, colId]);
    // Wechsel auf „Eigene Reihenfolge“: die bisherige Sortierung wird zur eigenen Reihenfolge, nichts springt
    const from = prev.rows[0]?.sort;
    if (patch.sort === "manuell" && isColumnSort(from) && from !== "manuell") {
      await db().query(
        `UPDATE tasks t SET position = x.rn FROM (
           SELECT id, row_number() OVER (ORDER BY ${SORT_SQL[from]}) AS rn FROM tasks WHERE column_id = $1
         ) x WHERE t.id = x.id`,
        [colId],
      );
    }
  }
  const { rows } = await db().query("SELECT id, name, role, position, color, sort FROM board_columns WHERE id = $1", [colId]);
  return mapColumn(rows[0]);
}

export async function deleteColumn(id: number): Promise<void> {
  await requireSession();
  const colId = cleanId(id);
  const { rows } = await db().query(
    "SELECT role, (SELECT count(*) FROM tasks WHERE column_id = $1)::int AS n FROM board_columns WHERE id = $1",
    [colId],
  );
  if (!rows[0]) return;
  if (rows[0].role) throw new Error("Diese Spalte nutzt die Automatik und bleibt bestehen. Umbenennen geht.");
  if (rows[0].n > 0) throw new Error("Die Spalte ist nicht leer. Verschieb die Karten erst.");
  await db().query("DELETE FROM board_columns WHERE id = $1", [colId]);
}

// ---------- Projekte ----------

export type ProjectInput = {
  title?: string;
  description?: string;
  areaId?: number | null;
  status?: ProjectStatus;
  startDate?: string | null;
  endDate?: string | null;
  color?: string | null;
};

async function readProject(id: number): Promise<Project> {
  const { rows } = await db().query(
    `SELECT p.id, p.title, p.description, p.area_id, p.status,
            to_char(p.start_date, 'YYYY-MM-DD') AS start_date, to_char(p.end_date, 'YYYY-MM-DD') AS end_date, p.position, p.color,
            count(t.id)::int AS total, count(t.id) FILTER (WHERE c.role = 'done')::int AS done
     FROM projects p LEFT JOIN tasks t ON t.project_id = p.id LEFT JOIN board_columns c ON c.id = t.column_id
     WHERE p.id = $1 GROUP BY p.id`,
    [id],
  );
  if (!rows[0]) throw new Error("Projekt nicht gefunden");
  return mapProject(rows[0]);
}

function checkRange(start: string | null, end: string | null) {
  if (start && end && end < start) throw new Error("Das Ende liegt vor dem Start.");
}

export async function createProject(input: ProjectInput): Promise<Project> {
  await requireSession();
  const start = cleanDate(input.startDate);
  const end = cleanDate(input.endDate);
  checkRange(start, end);
  const { rows } = await db().query(
    `INSERT INTO projects (title, description, area_id, start_date, end_date, position)
     VALUES ($1, $2, $3, $4, $5, COALESCE((SELECT max(position) FROM projects), 0) + 1) RETURNING id`,
    [cleanText(input.title, 120, "Titel", true), cleanText(input.description ?? "", 2000, "Beschreibung"), cleanId(input.areaId), start, end],
  );
  return readProject(rows[0].id);
}

export async function updateProject(id: number, patch: ProjectInput): Promise<Project> {
  await requireSession();
  const projectId = cleanId(id);
  if (!projectId) throw new Error("Projekt fehlt");
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (col: string, v: unknown) => {
    values.push(v);
    sets.push(`${col} = $${values.length}`);
  };
  if ("title" in patch) add("title", cleanText(patch.title, 120, "Titel", true));
  if ("description" in patch) add("description", cleanText(patch.description ?? "", 2000, "Beschreibung"));
  if ("areaId" in patch) add("area_id", cleanId(patch.areaId));
  if ("color" in patch) add("color", cleanColor(patch.color));
  if ("status" in patch) {
    if (!STATUSES.includes(patch.status as ProjectStatus)) throw new Error("Status ungültig");
    add("status", patch.status);
  }
  if ("startDate" in patch) add("start_date", cleanDate(patch.startDate));
  if ("endDate" in patch) add("end_date", cleanDate(patch.endDate));
  if (sets.length) {
    values.push(projectId);
    try {
      await db().query(`UPDATE projects SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length}`, values);
    } catch (err) {
      if ((err as { code?: string }).code === "23514") throw new Error("Das Ende liegt vor dem Start.");
      throw err;
    }
  }
  return readProject(projectId);
}

export async function deleteProject(id: number): Promise<void> {
  await requireSession();
  // Tasks bleiben erhalten, sie verlieren nur die Verbindung
  await db().query("DELETE FROM projects WHERE id = $1", [cleanId(id)]);
}

// ---------- Bereiche ----------

export async function createArea(name: string): Promise<void> {
  await requireSession();
  await db().query(
    "INSERT INTO areas (name, position) VALUES ($1, COALESCE((SELECT max(position) FROM areas), 0) + 1)",
    [cleanText(name, 60, "Name", true)],
  );
}

export async function renameArea(id: number, name: string): Promise<void> {
  await requireSession();
  await db().query("UPDATE areas SET name = $1 WHERE id = $2", [cleanText(name, 60, "Name", true), cleanId(id)]);
}

export async function setAreaColor(id: number, color: string | null): Promise<void> {
  await requireSession();
  await db().query("UPDATE areas SET color = $1 WHERE id = $2", [cleanColor(color), cleanId(id)]);
}

export async function deleteArea(id: number): Promise<void> {
  await requireSession();
  await db().query("DELETE FROM areas WHERE id = $1", [cleanId(id)]);
}
