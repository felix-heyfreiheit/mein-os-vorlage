import "server-only";
import { db } from "./db";
import { addDays, todayISO } from "./format";
import { mapTask, TASK_COLUMNS } from "./data";
import type { Task } from "./types";
import { weekStart } from "./zeit";

// Fokus wie in Quest (17.11.2026): Startscreen mit der wichtigsten Aufgabe für heute und ein Wochenplan,
// in dem er seine Fokus-Aufgaben auf Tage legt. „Eingeplant“ heißt: Fälligkeitsdatum an diesem Tag.

export type PlanTask = Task & {
  projectTitle: string | null;
  areaName: string | null;
  color: string | null; // Projektfarbe, sonst Bereichsfarbe
  done: boolean;
  planOrder: number | null; // eigene Reihenfolge im Tag (Planen), NULL = nach Prio
};

// Spalten, deren Aufgaben nicht deine Fokusarbeit sind (Claude arbeitet daran oder sie sind fertig)
const NOT_MINE = "('done', 'claude', 'night', 'review')";

const SELECT = `
  SELECT ${TASK_COLUMNS}, p.title AS project_title, a.name AS area_name, coalesce(p.color, a.color) AS color,
         (c.role = 'done') AS done, t.plan_order
  FROM tasks t
  JOIN board_columns c ON c.id = t.column_id
  LEFT JOIN projects p ON p.id = t.project_id
  LEFT JOIN areas a ON a.id = coalesce(t.area_id, p.area_id)`;

type Row = Parameters<typeof mapTask>[0] & { project_title: string | null; area_name: string | null; color: string | null; done: boolean; plan_order: number | null };

const map = (r: Row): PlanTask => ({
  ...mapTask(r),
  projectTitle: r.project_title,
  areaName: r.area_name,
  color: r.color,
  done: !!r.done,
  planOrder: r.plan_order ?? null,
});

// Was heute ansteht, wichtigste zuerst: höchste Prio, dann Spalte „Heute“, dann am längsten fällig
export async function focusQueue(limit = 8): Promise<PlanTask[]> {
  const { rows } = await db().query<Row>(
    `${SELECT}
     WHERE coalesce(c.role, '') NOT IN ${NOT_MINE}
       AND (c.role = 'today' OR (t.due_date IS NOT NULL AND t.due_date <= $1::date))
     ORDER BY t.priority DESC, (c.role = 'today') DESC, t.due_date NULLS LAST, t.position, t.id
     LIMIT $2`,
    [todayISO(), limit],
  );
  return rows.map(map);
}

export async function planTask(id: number): Promise<PlanTask | null> {
  const { rows } = await db().query<Row>(`${SELECT} WHERE t.id = $1`, [id]);
  return rows[0] ? map(rows[0]) : null;
}

export type PlanWeek = {
  start: string; // Montag
  days: string[]; // Mo bis So
  tasks: PlanTask[]; // eingeplant in dieser Woche (auch erledigte), dazu Überfälliges, wenn heute in der Woche liegt
  backlog: PlanTask[]; // offen ohne Datum
};

export async function planWeek(start: string): Promise<PlanWeek> {
  const end = addDays(start, 6);
  const today = todayISO();
  const withOverdue = today >= start && today <= end;
  const [week, backlog] = await Promise.all([
    db().query<Row>(
      `${SELECT}
       WHERE coalesce(c.role, '') NOT IN ('claude', 'night', 'review')
         AND t.due_date IS NOT NULL
         AND ((t.due_date BETWEEN $1::date AND $2::date) OR ($3 AND t.due_date < $1::date AND c.role <> 'done'))
       ORDER BY t.due_date, (c.role = 'done'), t.priority DESC, t.position, t.id`,
      [start, end, withOverdue],
    ),
    db().query<Row>(
      `${SELECT}
       WHERE coalesce(c.role, '') NOT IN ${NOT_MINE} AND t.due_date IS NULL
       ORDER BY (c.role = 'today') DESC, t.priority DESC, t.updated_at DESC
       LIMIT 60`,
    ),
  ]);
  return {
    start,
    days: Array.from({ length: 7 }, (_, i) => addDays(start, i)),
    tasks: week.rows.map(map),
    backlog: backlog.rows.map(map),
  };
}

// Planen als endloser Streifen (27.11.2026): beliebige Tage laden, die Oberfläche lädt beim Scrollen nach.
// Überfälliges aus früheren Wochen (offen, fällig vor dem Montag dieser Woche) steht immer auf heute.
export type PlanRange = {
  from: string;
  to: string;
  anchor: string; // Montag der aktuellen Woche
  tasks: PlanTask[];
  backlog: PlanTask[];
};

export async function planDays(from: string, to: string): Promise<PlanTask[]> {
  const anchor = weekStart(todayISO());
  const { rows } = await db().query<Row>(
    `${SELECT}
     WHERE coalesce(c.role, '') NOT IN ('claude', 'night', 'review')
       AND t.due_date IS NOT NULL
       AND ((t.due_date BETWEEN $1::date AND $2::date) OR (t.due_date < $3::date AND c.role <> 'done'))
     ORDER BY t.due_date, (c.role = 'done'), t.priority DESC, t.position, t.id`,
    [from, to, anchor],
  );
  return rows.map(map);
}

export async function planRange(from: string, to: string): Promise<PlanRange> {
  const [tasks, backlog] = await Promise.all([
    planDays(from, to),
    db().query<Row>(
      `${SELECT}
       WHERE coalesce(c.role, '') NOT IN ${NOT_MINE} AND t.due_date IS NULL
       ORDER BY (c.role = 'today') DESC, t.priority DESC, t.updated_at DESC
       LIMIT 60`,
    ),
  ]);
  return { from, to, anchor: weekStart(todayISO()), tasks, backlog: backlog.rows.map(map) };
}
