"use server";

import { hasSession } from "@/lib/auth";
import { isColor } from "@/lib/farben";
import { addDays, todayISO } from "@/lib/format";
import { createHabit, deleteHabit, moveHabit, setCheck, updateHabit, type HabitInput } from "@/lib/habits";
import { cleanReminder, type HabitForm } from "@/lib/habits-shared";

// Habit Tracker. Erwartbare Fehler als Rückgabewert (Next zeigt Ausnahmetexte in Produktion nicht an).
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

function clean(f: HabitForm): HabitInput {
  const title = String(f.title ?? "").trim();
  if (!title || title.length > 80) throw new InputError("Gib dem Habit einen Namen (bis 80 Zeichen)");
  const raw = String(f.amount ?? "").trim();
  let amount: number | null = null;
  if (raw) {
    amount = Number(raw.replace(",", "."));
    if (!Number.isInteger(amount) || amount < 1 || amount > 100000) throw new InputError("Menge: bitte eine ganze Zahl, zum Beispiel 10");
  }
  const unit = String(f.unit ?? "").trim();
  if (unit.length > 30) throw new InputError("Einheit: höchstens 30 Zeichen");
  const color = f.color && isColor(f.color) ? f.color : null;
  const icon = typeof f.icon === "string" && /^[a-z]{1,30}$/.test(f.icon) ? f.icon : null;
  if (f.reminder && !cleanReminder(f.reminder)) throw new InputError("Erinnerung: wähl mindestens eine Uhrzeit und einen Tag");
  return { title, amount, unit, color, icon, reminder: cleanReminder(f.reminder) };
}

export async function toggleHabitAction(habitId: number, day: string, done: boolean): Promise<Result> {
  return guard(async () => {
    if (!validId(habitId)) throw new InputError("Unbekanntes Habit");
    if (typeof day !== "string" || !DATE.test(day)) throw new InputError("Datum prüfen");
    // Bis morgen erlaubt: deine Zeitzone kann der Server-Zeit einen Tag voraus sein (offline abgehakt, später abgeglichen)
    if (day > addDays(todayISO(), 1)) throw new InputError("Tage in der Zukunft lassen sich nicht abhaken");
    await setCheck(habitId, day, !!done);
  });
}

export async function createHabitAction(form: HabitForm): Promise<Result<number>> {
  return guard(() => createHabit(clean(form)));
}

export async function updateHabitAction(id: number, form: HabitForm): Promise<Result> {
  return guard(async () => {
    if (!validId(id)) throw new InputError("Unbekanntes Habit");
    if (!(await updateHabit(id, clean(form)))) throw new InputError("Habit nicht gefunden");
  });
}

export async function deleteHabitAction(id: number): Promise<Result> {
  return guard(async () => {
    if (!validId(id)) throw new InputError("Unbekanntes Habit");
    await deleteHabit(id);
  });
}

export async function moveHabitAction(id: number, dir: number): Promise<Result> {
  return guard(async () => {
    if (!validId(id) || (dir !== -1 && dir !== 1)) throw new InputError("Unbekanntes Habit");
    await moveHabit(id, dir);
  });
}
