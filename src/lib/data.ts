import "server-only";
import { db } from "./db";
import { todayISO } from "./format";
import { isColumnSort, type Area, type ChecklistItem, type Column, type Project, type ProjectRef, type Task } from "./types";

// SQL-Bausteine: Datumsfelder als Text, damit keine Zeitzone dazwischenfunkt.
export const TASK_COLUMNS = `
  t.id, t.title, t.notes, t.column_id, t.position, t.area_id, t.project_id,
  to_char(t.due_date, 'YYYY-MM-DD') AS due_date, t.priority, t.owner, t.checklist,
  t.session_url, t.stand, t.stand_at, t.source, t.completed_at, t.created_at, t.updated_at, t.video_id,
  (SELECT m.link FROM mail_links m WHERE m.task_id = t.id ORDER BY m.updated_at DESC LIMIT 1) AS mail_url,
  coalesce((SELECT sum(extract(epoch FROM f.ended_at - f.started_at))::int FROM focus_sessions f WHERE f.task_id = t.id AND f.ended_at IS NOT NULL), 0) AS focus_seconds,
  (SELECT f.started_at FROM focus_sessions f WHERE f.task_id = t.id AND f.ended_at IS NULL LIMIT 1) AS focus_since`;

type TaskRow = {
  id: number;
  title: string;
  notes: string;
  column_id: number;
  position: number;
  area_id: number | null;
  project_id: number | null;
  due_date: string | null;
  priority: number;
  owner: Task["owner"];
  checklist: ChecklistItem[];
  session_url: string;
  stand: string;
  stand_at: Date | null;
  source: string;
  completed_at: Date | null;
  created_at: Date;
  updated_at: Date;
  focus_seconds: number | null;
  focus_since: Date | null;
  video_id: number | null;
  mail_url?: string | null;
};

export function mapTask(r: TaskRow): Task {
  return {
    id: r.id,
    title: r.title,
    notes: r.notes,
    columnId: r.column_id,
    position: Number(r.position),
    areaId: r.area_id,
    projectId: r.project_id,
    dueDate: r.due_date,
    priority: r.priority,
    owner: r.owner,
    checklist: Array.isArray(r.checklist) ? r.checklist : [],
    sessionUrl: r.session_url,
    stand: r.stand ?? "",
    standAt: r.stand_at ? r.stand_at.toISOString() : null,
    source: r.source,
    completedAt: r.completed_at ? r.completed_at.toISOString() : null,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    focusSeconds: Math.max(0, Number(r.focus_seconds ?? 0)),
    focusSince: r.focus_since ? r.focus_since.toISOString() : null,
    videoId: r.video_id ?? null,
    mailUrl: r.mail_url ?? null,
  };
}

export async function listColumns(): Promise<Column[]> {
  const { rows } = await db().query("SELECT id, name, role, position, color, sort FROM board_columns ORDER BY position, id");
  return rows.map((r) => ({ id: r.id, name: r.name, role: r.role, position: Number(r.position), color: r.color, sort: isColumnSort(r.sort) ? r.sort : "prio" }));
}

export async function listAreas(): Promise<Area[]> {
  const { rows } = await db().query("SELECT id, name, position, color FROM areas ORDER BY position, id");
  return rows.map((r) => ({ id: r.id, name: r.name, position: Number(r.position), color: r.color }));
}

export async function listTasks(where = "TRUE", params: unknown[] = []): Promise<Task[]> {
  const { rows } = await db().query<TaskRow>(
    `SELECT ${TASK_COLUMNS} FROM tasks t WHERE ${where} ORDER BY t.position, t.id`,
    params,
  );
  return rows.map(mapTask);
}

export async function listProjectRefs(): Promise<ProjectRef[]> {
  const { rows } = await db().query(
    "SELECT id, title, color FROM projects WHERE status <> 'abgeschlossen' ORDER BY position, id",
  );
  return rows.map((r) => ({ id: r.id, title: r.title, color: r.color }));
}

const PROJECT_SELECT = `
  SELECT p.id, p.title, p.description, p.area_id, p.status,
         to_char(p.start_date, 'YYYY-MM-DD') AS start_date, to_char(p.end_date, 'YYYY-MM-DD') AS end_date,
         p.position, p.color,
         (SELECT extract(epoch FROM pc.updated_at)::bigint::text FROM project_covers pc WHERE pc.project_id = p.id) AS cover_v,
         count(t.id)::int AS total,
         count(t.id) FILTER (WHERE c.role = 'done')::int AS done
  FROM projects p
  LEFT JOIN tasks t ON t.project_id = p.id
  LEFT JOIN board_columns c ON c.id = t.column_id`;

type ProjectRow = {
  id: number;
  title: string;
  description: string;
  area_id: number | null;
  status: Project["status"];
  start_date: string | null;
  end_date: string | null;
  position: number;
  color: string | null;
  cover_v?: string | null;
  total: number;
  done: number;
};

export function mapProject(r: ProjectRow): Project {
  return {
    color: r.color,
    id: r.id,
    title: r.title,
    description: r.description,
    areaId: r.area_id,
    status: r.status,
    startDate: r.start_date,
    endDate: r.end_date,
    position: Number(r.position),
    total: r.total,
    done: r.done,
    cover: r.cover_v ? `/api/projekte/${r.id}/bild?v=${r.cover_v}` : null,
  };
}

export async function listProjects(): Promise<Project[]> {
  const { rows } = await db().query<ProjectRow>(
    `${PROJECT_SELECT} GROUP BY p.id
     ORDER BY CASE p.status WHEN 'aktiv' THEN 0 WHEN 'pausiert' THEN 1 ELSE 2 END, p.end_date NULLS LAST, p.position, p.id`,
  );
  return rows.map(mapProject);
}

export async function getProject(id: number): Promise<Project | null> {
  const { rows } = await db().query<ProjectRow>(`${PROJECT_SELECT} WHERE p.id = $1 GROUP BY p.id`, [id]);
  return rows[0] ? mapProject(rows[0]) : null;
}

// Für die Startseite: was heute zählt (Spalte „Heute“, heute fällig oder überfällig), nicht erledigt.
export async function todaysTasks(limit = 7): Promise<Task[]> {
  const today = todayISO();
  const { rows } = await db().query<TaskRow>(
    `SELECT ${TASK_COLUMNS} FROM tasks t JOIN board_columns c ON c.id = t.column_id
     WHERE c.role IS DISTINCT FROM 'done'
       AND (c.role = 'today' OR (t.due_date IS NOT NULL AND t.due_date <= $1::date))
     ORDER BY t.priority DESC, t.due_date NULLS LAST, t.position
     LIMIT $2`,
    [today, limit],
  );
  return rows.map(mapTask);
}

export async function waitingForMe(limit = 5): Promise<Task[]> {
  const { rows } = await db().query<TaskRow>(
    `SELECT ${TASK_COLUMNS} FROM tasks t JOIN board_columns c ON c.id = t.column_id
     WHERE c.role = 'review' ORDER BY t.updated_at DESC LIMIT $1`,
    [limit],
  );
  return rows.map(mapTask);
}
