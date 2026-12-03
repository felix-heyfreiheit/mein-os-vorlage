"use server";

import { randomUUID } from "node:crypto";
import { hasSession } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  addEntry,
  confirmGoal,
  createGoal,
  createObjective,
  deleteObjective,
  objectiveExists,
  saveCheckin,
  setObjectiveState,
  updateObjective,
  deleteEntry,
  deleteGoal,
  getGoalRow,
  saveMilestones,
  setGoalDone,
  undoWeekStep,
  updateGoal,
  type GoalInput,
} from "@/lib/ziele";
import { GOAL_SOURCES, isConfidence, isGoalKind, isGoalSource, type Milestone } from "@/lib/ziele-shared";

// Ziele. Erwartbare Fehler als Rückgabewert (Next zeigt Ausnahmetexte in Produktion nicht an).
type Result<T = void> = { ok: true; data?: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const validId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

class InputError extends Error {}

async function guard<T>(fn: () => Promise<T>): Promise<Result<T>> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    return fail(err instanceof InputError ? err.message : "Nicht gespeichert");
  }
}

// „84,5“ oder „50.000“ als Zahl, leer = null
function number(v: unknown, label: string): number | null {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  let s = String(v).trim().replace(/\s|€/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  if (!Number.isFinite(n) || Math.abs(n) >= 1e12) throw new InputError(`${label}: bitte eine Zahl, zum Beispiel 84,5`);
  return Math.round(n * 100) / 100;
}

function date(v: unknown, label: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !DATE.test(v)) throw new InputError(`${label}: Datum prüfen`);
  return v;
}

async function area(v: unknown): Promise<number | null> {
  if (v === null || v === undefined || v === "") return null;
  const id = Number(v);
  if (!validId(id)) throw new InputError("Unbekannter Bereich");
  const { rowCount } = await db().query("SELECT 1 FROM areas WHERE id = $1", [id]);
  if (!rowCount) throw new InputError("Unbekannter Bereich");
  return id;
}

export type GoalForm = {
  objectiveId?: number | string | null;
  source?: string;
  habitId?: number | string | null;
  title: string;
  areaId: number | string | null;
  kind: string;
  unit: string;
  startValue: string;
  targetValue: string;
  startDate: string;
  dueDate: string;
  notes: string;
};

async function clean(f: GoalForm): Promise<GoalInput> {
  const title = String(f.title ?? "").trim();
  if (!title || title.length > 120) throw new InputError("Gib dem Ziel einen Namen (bis 120 Zeichen)");
  if (!isGoalKind(f.kind)) throw new InputError("Art des Ziels wählen");
  const startDate = date(f.startDate, "Start");
  const dueDate = date(f.dueDate, "Bis");
  if (startDate && dueDate && startDate > dueDate) throw new InputError("Das Enddatum liegt vor dem Start");
  const source = f.source ?? "manuell";
  if (!isGoalSource(source)) throw new InputError("Quelle wählen");
  if (!GOAL_SOURCES.find((x) => x.key === source)!.kinds.includes(f.kind)) throw new InputError("Diese Quelle passt nicht zu der Art");
  const auto = source === "youtube" || source === "pipeline";
  const targetValue = !auto && (f.kind === "zahl" || f.kind === "woche" || f.kind === "zaehler") ? number(f.targetValue, "Zielwert") : null;
  if (f.kind === "woche" && !(targetValue && targetValue > 0)) throw new InputError("Wie oft pro Woche? Zum Beispiel 5");
  if (f.kind === "zaehler" && !(targetValue && targetValue > 0)) throw new InputError("Bis wohin zählst du? Zum Beispiel 18");
  if (!auto && f.kind === "zahl" && targetValue === null) throw new InputError("Zielwert eintragen, zum Beispiel 83");
  let habitId: number | null = null;
  if (source === "habit") {
    habitId = Number(f.habitId);
    if (!validId(habitId) || !(await db().query("SELECT 1 FROM habits WHERE id = $1", [habitId])).rowCount) throw new InputError("Habit wählen");
  }
  let objectiveId: number | null = null;
  if (f.objectiveId !== undefined && f.objectiveId !== null && f.objectiveId !== "") {
    objectiveId = Number(f.objectiveId);
    if (!validId(objectiveId) || !(await objectiveExists(objectiveId))) throw new InputError("Unbekanntes Objective");
  }
  return {
    objectiveId,
    source,
    habitId,
    title,
    areaId: await area(f.areaId),
    kind: f.kind,
    unit: String(f.unit ?? "").trim().slice(0, 20),
    startValue: f.kind === "zahl" && !auto ? number(f.startValue, "Start") : null,
    targetValue,
    startDate,
    dueDate,
    notes: String(f.notes ?? "").slice(0, 4000),
  };
}

export async function createGoalAction(f: GoalForm): Promise<Result<number>> {
  return guard(async () => createGoal(await clean(f)));
}

// Bei automatischen KRs (Pipeline, YouTube) kommen Stand, Ziel und Zeitraum aus der Quelle. Das Objective bleibt, wenn das Formular keins nennt.
export async function updateGoalAction(id: number, f: GoalForm): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Ziel");
  return guard(async () => {
    const row = await getGoalRow(id);
    if (!row) throw new InputError("Ziel gibt es nicht mehr");
    const g = await clean({ ...f, objectiveId: f.objectiveId ?? row.objective_id });
    if (g.kind === "zaehler" && row.kind !== "zaehler") g.startValue = 0;
    await updateGoal(id, g);
    // Ohne Einträge ist der Startwert auch der Stand
    if (g.kind === "zahl") await db().query("UPDATE goals SET current_value = start_value WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM goal_entries WHERE goal_id = $1 AND value IS NOT NULL)", [id]);
    return undefined;
  });
}

export async function confirmGoalAction(id: number): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Ziel");
  return guard(() => confirmGoal(id));
}

export async function setGoalDoneAction(id: number, done: boolean): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Ziel");
  return guard(() => setGoalDone(id, !!done));
}

export async function deleteGoalAction(id: number): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Ziel");
  return guard(() => deleteGoal(id));
}

// Neuer Stand: Wert setzen (zahl) oder +1 (woche)
export async function addGoalEntryAction(id: number, e: { value?: string | number; step?: number; note?: string; day?: string }): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Ziel");
  return guard(async () => {
    const row = await getGoalRow(id);
    if (!row) throw new InputError("Ziel gibt es nicht mehr");
    if (row.source !== "manuell") throw new InputError(row.source === "habit" ? "Der Stand kommt aus dem Habit: dort abhaken" : "Der Stand kommt automatisch aus der Quelle");
    const day = date(e.day, "Tag") ?? undefined;
    const note = String(e.note ?? "").trim().slice(0, 300);
    if (row.kind === "zaehler") {
      // Hochzählen (step) oder Stand direkt setzen (value)
      let value: number | null;
      if (e.value !== undefined && String(e.value).trim() !== "") value = number(e.value, "Stand");
      else {
        const step = Number(e.step ?? 1);
        if (!Number.isFinite(step) || step === 0 || Math.abs(step) > 1000) throw new InputError("Schritt prüfen");
        value = Math.max(0, (Number(row.current_value) || 0) + step);
      }
      if (value === null || value < 0) throw new InputError("Stand prüfen");
      await addEntry(id, { value, note, day });
    } else if (row.kind === "woche") {
      const step = Number(e.step ?? 1);
      if (!Number.isFinite(step) || step <= 0 || step > 100) throw new InputError("Schritt prüfen");
      await addEntry(id, { delta: step, note, day });
    } else if (row.kind === "zahl") {
      const value = number(e.value, "Stand");
      if (value === null) throw new InputError("Neuen Stand eintragen, zum Beispiel 84,5");
      await addEntry(id, { value, note, day });
    } else {
      throw new InputError("Bei diesem Ziel gibt es keinen Stand");
    }
    return undefined;
  });
}

export async function undoWeekStepAction(id: number): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Ziel");
  return guard(() => undoWeekStep(id));
}

export async function deleteGoalEntryAction(goalId: number, entryId: number): Promise<Result> {
  if (!validId(goalId) || !validId(entryId)) return fail("Unbekannter Eintrag");
  return guard(() => deleteEntry(goalId, entryId));
}

export async function saveMilestonesAction(id: number, list: Milestone[]): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Ziel");
  if (!Array.isArray(list) || list.length > 50) return fail("Höchstens 50 Schritte");
  const clean = list
    .map((m) => ({ id: typeof m.id === "string" && m.id.length <= 40 ? m.id : randomUUID(), text: String(m.text ?? "").trim().slice(0, 200), done: !!m.done }))
    .filter((m) => m.text);
  return guard(() => saveMilestones(id, clean));
}

// ---------- Objectives ----------

export type ObjectiveForm = { title: string; areaId: number | string | null; notes: string; startDate: string; dueDate: string };

async function cleanObjective(f: ObjectiveForm) {
  const title = String(f.title ?? "").trim();
  if (!title || title.length > 160) throw new InputError("Gib dem Objective einen Namen (bis 160 Zeichen)");
  const startDate = date(f.startDate, "Start");
  const dueDate = date(f.dueDate, "Bis");
  if (startDate && dueDate && startDate > dueDate) throw new InputError("Das Enddatum liegt vor dem Start");
  return { title, areaId: await area(f.areaId), notes: String(f.notes ?? "").slice(0, 4000), startDate, dueDate };
}

export async function createObjectiveAction(f: ObjectiveForm): Promise<Result<number>> {
  return guard(async () => createObjective(await cleanObjective(f)));
}

export async function updateObjectiveAction(id: number, f: ObjectiveForm): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Objective");
  return guard(async () => updateObjective(id, await cleanObjective(f)));
}

export async function setObjectiveStateAction(id: number, state: { done?: boolean; archived?: boolean }): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Objective");
  return guard(() =>
    setObjectiveState(id, { done: state.done === undefined ? undefined : !!state.done, archived: state.archived === undefined ? undefined : !!state.archived }),
  );
}

export async function deleteObjectiveAction(id: number): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Objective");
  return guard(() => deleteObjective(id));
}

export async function saveCheckinAction(id: number, week: string, c: { confidence: string | null; note: string }): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Objective");
  if (typeof week !== "string" || !DATE.test(week)) return fail("Woche prüfen");
  const confidence = c.confidence === null || c.confidence === "" ? null : c.confidence;
  if (confidence !== null && !isConfidence(confidence)) return fail("Ampel prüfen");
  return guard(async () => {
    if (!(await objectiveExists(id))) throw new InputError("Objective gibt es nicht mehr");
    await saveCheckin(id, week, { confidence, note: String(c.note ?? "").trim().slice(0, 1000) });
  });
}
