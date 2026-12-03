import "server-only";
import { db } from "./db";
import { addDays, euro, todayISO } from "./format";
import { pipelineSettings, pipelineStats } from "./pipeline";
import { youtubeGoal } from "./youtube";
import { weekStart } from "./zeit";
import type { Checkin, Confidence, Goal, GoalEntry, GoalKind, GoalSource, Milestone, Objective } from "./ziele-shared";

// Ziele (Karte 26). Logik für Seite, Aktionen und Connector.
// Pipeline- und YouTube-Ziele holen Stand, Zielwert und Zeitraum live aus ihrer Quelle (dort ändern, nicht hier).

const WEEKS_SHOWN = 8;
const ENTRIES_SHOWN = 30;

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

type GoalRow = {
  id: number;
  objective_id: number | null;
  habit_id: number | null;
  title: string;
  area_id: number | null;
  kind: GoalKind;
  source: Goal["source"];
  unit: string;
  start_value: string | null;
  current_value: string | null;
  target_value: string | null;
  start_date: string | null;
  due_date: string | null;
  milestones: Milestone[];
  notes: string;
  draft: boolean;
  done_at: Date | null;
};

// KRs übernehmen den Zeitraum ihres Objectives, eigene Daten gelten nur bei alten Zielen ohne Objective
const GOAL_SELECT = `SELECT g.id, g.objective_id, g.habit_id, g.title, COALESCE(o.area_id, g.area_id) AS area_id, g.kind, g.source, g.unit,
  g.start_value, g.current_value, g.target_value,
  to_char(COALESCE(o.start_date, g.start_date), 'YYYY-MM-DD') AS start_date, to_char(COALESCE(o.due_date, g.due_date), 'YYYY-MM-DD') AS due_date,
  g.milestones, g.notes, g.draft, g.done_at FROM goals g LEFT JOIN objectives o ON o.id = g.objective_id`;

export async function listGoals(today = todayISO()): Promise<Goal[]> {
  const { rows } = await db().query<GoalRow>(`${GOAL_SELECT} ORDER BY g.done_at IS NOT NULL, g.position, g.id`);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const { rows: entryRows } = await db().query(
    `SELECT id, goal_id, to_char(day, 'YYYY-MM-DD') AS day, value, delta, note
     FROM goal_entries WHERE goal_id = ANY($1::int[]) ORDER BY day DESC, created_at DESC, id DESC`,
    [ids],
  );
  const byGoal = new Map<number, GoalEntry[]>();
  for (const e of entryRows) {
    const list = byGoal.get(e.goal_id) ?? [];
    list.push({ id: e.id, day: e.day, value: num(e.value), delta: num(e.delta), note: e.note });
    byGoal.set(e.goal_id, list);
  }

  const thisWeek = weekStart(today);
  const auto = await autoValues(rows, today);
  const habitDays = await habitChecks(rows);

  return rows.map((r) => {
    const all = byGoal.get(r.id) ?? [];
    // Habit-KRs zählen Haken statt Einträge: jeder Haken ein Schritt
    const habit = r.source === "habit" && r.habit_id !== null ? (habitDays.get(r.habit_id) ?? []) : null;
    const countIn = (from: string, to: string) =>
      habit ? habit.filter((d) => d >= from && d <= to).length : all.filter((e) => e.day >= from && e.day <= to).reduce((a, e) => a + (e.delta ?? 0), 0);
    const weeks =
      r.kind === "woche"
        ? Array.from({ length: WEEKS_SHOWN }, (_, i) => {
            const start = addDays(thisWeek, -7 * (WEEKS_SHOWN - 1 - i));
            return { start, count: countIn(start, addDays(start, 6)) };
          }).filter((w) => !r.start_date || addDays(w.start, 6) >= r.start_date)
        : [];
    // Wochen im Zeitraum: geschafft zählt jede abgeschlossene Woche mit Zielwert, die laufende nur, wenn schon erreicht
    let weeksMet = 0;
    let weeksTotal: number | null = null;
    if (r.kind === "woche" && r.start_date && r.due_date && r.due_date >= r.start_date) {
      const target = num(r.target_value) ?? 0;
      const first = weekStart(r.start_date);
      const last = weekStart(r.due_date);
      weeksTotal = Math.round((Date.parse(`${last}T12:00:00Z`) - Date.parse(`${first}T12:00:00Z`)) / (7 * 86400000)) + 1;
      for (let w = first; w <= last && w <= thisWeek; w = addDays(w, 7)) {
        if (target > 0 && countIn(w, addDays(w, 6)) >= target) weeksMet++;
      }
    }
    const habitCount = habit && r.kind === "zaehler" ? countIn(r.start_date ?? "0000-01-01", r.due_date ?? "9999-12-31") : null;
    const g: Goal = {
      id: r.id,
      objectiveId: r.objective_id,
      habitId: r.habit_id,
      title: r.title,
      areaId: r.area_id,
      kind: r.kind,
      source: r.source,
      unit: r.unit,
      startValue: r.kind === "zaehler" ? 0 : num(r.start_value),
      currentValue: habitCount ?? (r.kind === "zaehler" ? (num(r.current_value) ?? 0) : num(r.current_value)),
      targetValue: num(r.target_value),
      startDate: r.start_date,
      dueDate: r.due_date,
      milestones: Array.isArray(r.milestones) ? r.milestones : [],
      notes: r.notes,
      draft: r.draft,
      doneAt: r.done_at ? r.done_at.toISOString() : null,
      entries: habit ? [] : all.slice(0, ENTRIES_SHOWN),
      weeks,
      weeksMet,
      weeksTotal,
      extra: "",
    };
    const a = auto.get(r.source);
    return a ? { ...g, ...a } : g;
  });
}

// Haken der verknüpften Habits (ein Jahr reicht für jeden Objective-Zeitraum)
async function habitChecks(rows: GoalRow[]): Promise<Map<number, string[]>> {
  const ids = [...new Set(rows.filter((r) => r.source === "habit" && r.habit_id !== null).map((r) => r.habit_id!))];
  const out = new Map<number, string[]>();
  if (!ids.length) return out;
  const { rows: c } = await db().query<{ habit_id: number; day: string }>(
    "SELECT habit_id, to_char(day, 'YYYY-MM-DD') AS day FROM habit_checks WHERE habit_id = ANY($1::int[]) AND day >= now() - interval '400 days'",
    [ids],
  );
  for (const x of c) out.set(x.habit_id, [...(out.get(x.habit_id) ?? []), x.day]);
  return out;
}

// Stand aus Pipeline und YouTube. Fällt eine Quelle aus, bleibt das Ziel ohne Stand stehen.
async function autoValues(rows: GoalRow[], today: string): Promise<Map<string, Partial<Goal>>> {
  const out = new Map<string, Partial<Goal>>();
  if (rows.some((r) => r.source === "pipeline")) {
    try {
      const [s, p] = await Promise.all([pipelineStats(), pipelineSettings()]);
      out.set("pipeline", {
        startValue: 0,
        currentValue: s.gewonnen,
        targetValue: s.ziel,
        startDate: p.ab,
        dueDate: s.bis,
        unit: "€",
        extra: s.imAngebot > 0 ? `im Angebot ${euro(s.imAngebot)}` : "",
      });
    } catch {
      out.set("pipeline", { extra: "Pipeline gerade nicht lesbar" });
    }
  }
  if (rows.some((r) => r.source === "youtube")) {
    const g = await youtubeGoal();
    const { rows: c } = await db().query<{ done: number; planned: number }>(
      `SELECT count(*) FILTER (WHERE veroeffentlicht BETWEEN $1 AND $2)::int AS done,
              count(*) FILTER (WHERE veroeffentlicht IS NULL AND geplant BETWEEN $3 AND $2)::int AS planned
       FROM videos`,
      [g.ab, g.bis, today],
    );
    out.set("youtube", {
      startValue: 0,
      currentValue: c[0]?.done ?? 0,
      targetValue: g.ziel,
      startDate: g.ab,
      dueDate: g.bis,
      unit: "Videos",
      extra: c[0]?.planned ? `${c[0].planned} mit Datum geplant` : "",
    });
  }
  return out;
}

export async function getGoalRow(id: number): Promise<GoalRow | null> {
  const { rows } = await db().query<GoalRow>(`${GOAL_SELECT} WHERE g.id = $1`, [id]);
  return rows[0] ?? null;
}

export type GoalInput = {
  objectiveId: number | null;
  source: GoalSource;
  habitId: number | null;
  title: string;
  areaId: number | null;
  kind: GoalKind;
  unit: string;
  startValue: number | null;
  targetValue: number | null;
  startDate: string | null;
  dueDate: string | null;
  notes: string;
};

export async function createGoal(g: GoalInput): Promise<number> {
  const { rows } = await db().query(
    `INSERT INTO goals (objective_id, source, habit_id, title, area_id, kind, unit, start_value, current_value, target_value, start_date, due_date, notes, position)
     VALUES ($10, $11, $12, $1, $2, $3, $4, $5, $5, $6, $7, $8, $9, COALESCE((SELECT max(position) FROM goals), 0) + 1) RETURNING id`,
    [
      g.title, g.areaId, g.kind, g.unit,
      g.kind === "zahl" ? g.startValue : g.kind === "zaehler" ? 0 : null,
      g.targetValue, g.startDate, g.dueDate, g.notes, g.objectiveId, g.source, g.habitId,
    ],
  );
  return rows[0].id;
}

// Jede Änderung von dir nimmt die Markierung „Entwurf“ weg
export async function updateGoal(id: number, g: Partial<GoalInput>): Promise<void> {
  const map: Record<keyof GoalInput, string> = {
    objectiveId: "objective_id",
    source: "source",
    habitId: "habit_id",
    title: "title",
    areaId: "area_id",
    kind: "kind",
    unit: "unit",
    startValue: "start_value",
    targetValue: "target_value",
    startDate: "start_date",
    dueDate: "due_date",
    notes: "notes",
  };
  const sets: string[] = [];
  const values: unknown[] = [id];
  for (const [k, col] of Object.entries(map) as [keyof GoalInput, string][]) {
    if (g[k] === undefined) continue;
    values.push(g[k]);
    sets.push(`${col} = $${values.length}`);
  }
  await db().query(`UPDATE goals SET ${[...sets, "draft = false", "updated_at = now()"].join(", ")} WHERE id = $1`, values);
}

export async function confirmGoal(id: number): Promise<void> {
  await db().query("UPDATE goals SET draft = false, updated_at = now() WHERE id = $1", [id]);
}

export async function setGoalDone(id: number, done: boolean): Promise<void> {
  await db().query("UPDATE goals SET done_at = CASE WHEN $2 THEN COALESCE(done_at, now()) ELSE NULL END, draft = false, updated_at = now() WHERE id = $1", [id, done]);
}

export async function deleteGoal(id: number): Promise<void> {
  await db().query("DELETE FROM goals WHERE id = $1", [id]);
}

export async function saveMilestones(id: number, list: Milestone[]): Promise<void> {
  await db().query("UPDATE goals SET milestones = $2, draft = false, updated_at = now() WHERE id = $1", [id, JSON.stringify(list)]);
}

// Neuer Stand (zahl) oder ein Schritt (woche). Beim ersten Stand ohne Ausgangswert gilt er als Start.
export async function addEntry(id: number, e: { value?: number; delta?: number; note?: string; day?: string }): Promise<void> {
  const client = await db().connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO goal_entries (goal_id, day, value, delta, note) VALUES ($1, $2, $3, $4, $5)", [
      id,
      e.day ?? todayISO(),
      e.value ?? null,
      e.delta ?? null,
      e.note ?? "",
    ]);
    if (e.value !== undefined) {
      await client.query(
        `UPDATE goals SET start_value = COALESCE(start_value, $2), updated_at = now(),
           current_value = (SELECT value FROM goal_entries WHERE goal_id = $1 AND value IS NOT NULL ORDER BY day DESC, created_at DESC, id DESC LIMIT 1)
         WHERE id = $1`,
        [id, e.value],
      );
    } else {
      await client.query("UPDATE goals SET updated_at = now() WHERE id = $1", [id]);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// Eintrag löschen, der Stand fällt auf den letzten verbleibenden Eintrag zurück
export async function deleteEntry(goalId: number, entryId: number): Promise<void> {
  await db().query("DELETE FROM goal_entries WHERE id = $1 AND goal_id = $2", [entryId, goalId]);
  await db().query(
    `UPDATE goals SET updated_at = now(),
       current_value = COALESCE((SELECT value FROM goal_entries WHERE goal_id = $1 AND value IS NOT NULL ORDER BY day DESC, created_at DESC, id DESC LIMIT 1),
                                CASE WHEN kind = 'zahl' THEN start_value END)
     WHERE id = $1`,
    [goalId],
  );
}

// Letzten Schritt der laufenden Woche zurücknehmen (Knopf „−1“)
export async function undoWeekStep(id: number, today = todayISO()): Promise<void> {
  await db().query(
    `DELETE FROM goal_entries WHERE id = (
       SELECT id FROM goal_entries WHERE goal_id = $1 AND delta IS NOT NULL AND day >= $2 ORDER BY day DESC, created_at DESC, id DESC LIMIT 1)`,
    [id, weekStart(today)],
  );
}

export async function findGoal(ref: string | number): Promise<number | null> {
  if (typeof ref === "number" || /^\d+$/.test(String(ref))) {
    const { rows } = await db().query("SELECT id FROM goals WHERE id = $1", [Number(ref)]);
    if (rows[0]) return rows[0].id;
  }
  const { rows } = await db().query(
    `SELECT g.id FROM goals g LEFT JOIN objectives o ON o.id = g.objective_id
     WHERE g.title ILIKE $1 ORDER BY o.archived_at IS NOT NULL, g.done_at IS NOT NULL, g.position LIMIT 1`,
    [`%${String(ref).trim()}%`],
  );
  return rows[0]?.id ?? null;
}

// ---------- Objectives ----------

type ObjectiveRow = {
  id: number;
  title: string;
  area_id: number | null;
  notes: string;
  start_date: string | null;
  due_date: string | null;
  done_at: Date | null;
  archived_at: Date | null;
};

const CHECKINS_SHOWN = 12;

// Objectives mit ihren KRs und den letzten Check-ins. Aktive zuerst, dann erreichte, dann Archiv.
export async function listObjectives(today = todayISO()): Promise<Objective[]> {
  const [{ rows }, goals, { rows: ck }] = await Promise.all([
    db().query<ObjectiveRow>(
      `SELECT id, title, area_id, notes, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(due_date, 'YYYY-MM-DD') AS due_date, done_at, archived_at
       FROM objectives ORDER BY archived_at IS NOT NULL, done_at IS NOT NULL, position, id`,
    ),
    listGoals(today),
    db().query<{ objective_id: number; week_start: string; confidence: Confidence | null; note: string }>(
      `SELECT objective_id, to_char(week_start, 'YYYY-MM-DD') AS week_start, confidence, note FROM objective_checkins ORDER BY week_start DESC`,
    ),
  ]);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    areaId: r.area_id,
    notes: r.notes,
    startDate: r.start_date,
    dueDate: r.due_date,
    doneAt: r.done_at?.toISOString() ?? null,
    archivedAt: r.archived_at?.toISOString() ?? null,
    krs: goals.filter((g) => g.objectiveId === r.id),
    checkins: ck
      .filter((c) => c.objective_id === r.id)
      .slice(0, CHECKINS_SHOWN)
      .map((c): Checkin => ({ weekStart: c.week_start, confidence: c.confidence, note: c.note })),
  }));
}

export type ObjectiveInput = { title: string; areaId: number | null; notes: string; startDate: string | null; dueDate: string | null };

export async function createObjective(o: ObjectiveInput): Promise<number> {
  const { rows } = await db().query<{ id: number }>(
    `INSERT INTO objectives (title, area_id, notes, start_date, due_date, position)
     VALUES ($1, $2, $3, $4, $5, COALESCE((SELECT max(position) FROM objectives), 0) + 1) RETURNING id`,
    [o.title, o.areaId, o.notes, o.startDate, o.dueDate],
  );
  return rows[0].id;
}

export async function updateObjective(id: number, o: ObjectiveInput): Promise<void> {
  await db().query(
    "UPDATE objectives SET title = $2, area_id = $3, notes = $4, start_date = $5, due_date = $6, updated_at = now() WHERE id = $1",
    [id, o.title, o.areaId, o.notes, o.startDate, o.dueDate],
  );
}

export async function objectiveExists(id: number): Promise<boolean> {
  const { rowCount } = await db().query("SELECT 1 FROM objectives WHERE id = $1", [id]);
  return !!rowCount;
}

export async function setObjectiveState(id: number, state: { done?: boolean; archived?: boolean }): Promise<void> {
  if (state.done !== undefined)
    await db().query("UPDATE objectives SET done_at = CASE WHEN $2 THEN COALESCE(done_at, now()) ELSE NULL END, updated_at = now() WHERE id = $1", [id, state.done]);
  if (state.archived !== undefined)
    await db().query("UPDATE objectives SET archived_at = CASE WHEN $2 THEN COALESCE(archived_at, now()) ELSE NULL END, updated_at = now() WHERE id = $1", [id, state.archived]);
}

export async function deleteObjective(id: number): Promise<void> {
  await db().query("DELETE FROM objectives WHERE id = $1", [id]);
}

// Check-in einer Woche: Ampel und Notiz, leer gespeichert heißt löschen
export async function saveCheckin(objectiveId: number, week: string, c: { confidence: Confidence | null; note: string }): Promise<void> {
  if (!c.confidence && !c.note) {
    await db().query("DELETE FROM objective_checkins WHERE objective_id = $1 AND week_start = $2", [objectiveId, week]);
    return;
  }
  await db().query(
    `INSERT INTO objective_checkins (objective_id, week_start, confidence, note) VALUES ($1, $2, $3, $4)
     ON CONFLICT (objective_id, week_start) DO UPDATE SET confidence = EXCLUDED.confidence, note = EXCLUDED.note, updated_at = now()`,
    [objectiveId, week, c.confidence, c.note],
  );
}
