import "server-only";
import { db } from "./db";
import { addDays, todayISO } from "./format";
import { cleanReminder, type Habit, type HabitReminder } from "./habits-shared";

// Habit Tracker. Geladen werden die Haken der letzten 400 Tage, das reicht für Serien und Ansicht.
const HISTORY_DAYS = 400;

type Row = { id: number; title: string; amount: number | null; unit: string; color: string | null; icon: string | null; reminder: unknown; checks: string[] | null };

export async function listHabits(today = todayISO()): Promise<Habit[]> {
  const { rows } = await db().query<Row>(
    `SELECT h.id, h.title, h.amount, h.unit, h.color, h.icon, h.reminder,
       (SELECT array_agg(to_char(c.day, 'YYYY-MM-DD') ORDER BY c.day DESC) FROM habit_checks c
         WHERE c.habit_id = h.id AND c.day >= $1::date) AS checks
     FROM habits h ORDER BY h.position, h.id`,
    [addDays(today, -HISTORY_DAYS)],
  );
  return rows.map((r) => ({ id: r.id, title: r.title, amount: r.amount, unit: r.unit, color: r.color, icon: r.icon, checks: r.checks ?? [], reminder: cleanReminder(r.reminder) }));
}

export async function setCheck(habitId: number, day: string, done: boolean): Promise<void> {
  if (done) {
    await db().query("INSERT INTO habit_checks (habit_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING", [habitId, day]);
  } else {
    await db().query("DELETE FROM habit_checks WHERE habit_id = $1 AND day = $2", [habitId, day]);
  }
}

export type HabitInput = { title: string; amount: number | null; unit: string; color: string | null; icon: string | null; reminder: HabitReminder | null };

export async function createHabit(v: HabitInput): Promise<number> {
  const { rows } = await db().query<{ id: number }>(
    `INSERT INTO habits (title, amount, unit, color, icon, reminder, position)
     VALUES ($1, $2, $3, $4, $5, $6, COALESCE((SELECT max(position) FROM habits), 0) + 1) RETURNING id`,
    [v.title, v.amount, v.unit, v.color, v.icon, v.reminder ? JSON.stringify(v.reminder) : null],
  );
  return rows[0].id;
}

export async function updateHabit(id: number, v: HabitInput): Promise<boolean> {
  const { rowCount } = await db().query(
    "UPDATE habits SET title = $2, amount = $3, unit = $4, color = $5, icon = $6, reminder = $7, updated_at = now() WHERE id = $1",
    [id, v.title, v.amount, v.unit, v.color, v.icon, v.reminder ? JSON.stringify(v.reminder) : null],
  );
  return !!rowCount;
}

export async function deleteHabit(id: number): Promise<void> {
  await db().query("DELETE FROM habits WHERE id = $1", [id]);
}

// Eine Stelle nach oben (-1) oder unten (+1): tauscht die Position mit dem Nachbarn
export async function moveHabit(id: number, dir: -1 | 1): Promise<void> {
  const { rows } = await db().query<{ id: number }>("SELECT id FROM habits ORDER BY position, id");
  const i = rows.findIndex((r) => r.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= rows.length) return;
  const ids = rows.map((r) => r.id);
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await db().query("UPDATE habits h SET position = v.pos FROM unnest($1::int[]) WITH ORDINALITY AS v(id, pos) WHERE h.id = v.id", [ids]);
}
