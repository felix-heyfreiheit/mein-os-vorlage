// Habit Tracker: Typen und Rechnungen für Server und Browser.

export type Habit = {
  id: number;
  title: string;
  amount: number | null;
  unit: string;
  color: string | null;
  icon: string | null;
  checks: string[]; // abgehakte Tage (JJJJ-MM-TT), neueste zuerst
  reminder: HabitReminder | null;
};

// Push-Erinnerung (Karte 144): Uhrzeiten (HH:MM) an bestimmten Wochentagen (ISO, 1 = Montag).
// skipDone: keine Meldung, wenn das Habit an dem Tag schon abgehakt ist.
export type HabitReminder = { times: string[]; days: number[]; skipDone: boolean };

export type HabitForm = { title: string; amount: string; unit: string; color: string | null; icon: string | null; reminder: HabitReminder | null };

export const HABIT_DAYS_SHOWN = 7;
export const UNIT_SUGGESTIONS = ["Minuten", "Check", "Mal", "Seiten"];
export const REMINDER_MAX_TIMES = 4;
export const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
export const WEEKDAYS = [1, 2, 3, 4, 5];
export const DAY_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// Prüft und ordnet eine Erinnerung. Ungültiges fliegt raus, ohne Uhrzeit oder Tag gibt es keine Erinnerung.
export function cleanReminder(r: unknown): HabitReminder | null {
  if (!r || typeof r !== "object") return null;
  const v = r as Partial<HabitReminder>;
  const times = [...new Set((Array.isArray(v.times) ? v.times : []).filter((t): t is string => typeof t === "string" && TIME.test(t)))].sort().slice(0, REMINDER_MAX_TIMES);
  const days = [...new Set((Array.isArray(v.days) ? v.days : []).filter((d): d is number => Number.isInteger(d) && d >= 1 && d <= 7))].sort();
  if (!times.length || !days.length) return null;
  return { times, days, skipDone: v.skipDone !== false };
}

// Kurz für Karte und Dialog: „täglich“, „Mo bis Fr“, „Wochenende“ oder die Tage einzeln
export function reminderDaysLabel(days: number[]): string {
  const key = [...days].sort().join(",");
  if (key === ALL_DAYS.join(",")) return "täglich";
  if (key === WEEKDAYS.join(",")) return "Mo bis Fr";
  if (key === "6,7") return "Wochenende";
  return [...days].sort().map((d) => DAY_SHORT[d - 1]).join(", ");
}

export function reminderLabel(r: HabitReminder): string {
  return `${r.times.join(", ")} ${reminderDaysLabel(r.days)}`;
}

// ISO-Wochentag eines Datums (JJJJ-MM-TT), 1 = Montag
export function isoWeekday(iso: string): number {
  return ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
}

export function habitMeta(h: Pick<Habit, "amount" | "unit">): string {
  if (h.amount === null) return h.unit;
  return `${h.amount} ${h.unit}`.trim();
}

function shift(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Serie wie in der bisherigen App: zählt die Haken rückwärts ab heute. Ein einzelner verpasster Tag
// unterbricht nicht, erst zwei verpasste Tage in Folge. Heute noch offen zählt nicht als verpasst.
export function streak(checks: Iterable<string>, today: string): number {
  const set = new Set(checks);
  let count = 0;
  let misses = 0;
  let day = set.has(today) ? today : shift(today, -1);
  // Höchstens drei Jahre zurück, damit die Schleife sicher endet
  for (let i = 0; i < 1100; i++) {
    if (set.has(day)) {
      count++;
      misses = 0;
    } else if (++misses >= 2) break;
    day = shift(day, -1);
  }
  return count;
}

// Die letzten Tage bis heute, ältester zuerst
export function shownDays(today: string, n = HABIT_DAYS_SHOWN): string[] {
  return Array.from({ length: n }, (_, i) => shift(today, i - (n - 1)));
}
