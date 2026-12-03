import { PROFIL } from "@/profil";
// Datumshilfen. „Heute“ gilt in der Zeitzone aus src/profil.ts.
export const TZ = PROFIL.zeitzone;

export function todayISO(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// „Heute“, „Morgen“, „Gestern“, sonst „Mi 11.11.“
export function formatDue(iso: string | null, today = todayISO()): string {
  if (!iso) return "";
  if (iso === today) return "Heute";
  if (iso === addDays(today, 1)) return "Morgen";
  if (iso === addDays(today, -1)) return "Gestern";
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" })
    .format(d)
    .replace(",", "");
}

export function isOverdue(iso: string | null, today = todayISO()): boolean {
  return !!iso && iso < today;
}

export function formatRange(start: string | null, end: string | null): string {
  const f = (iso: string) =>
    new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
  if (start && end) return `${f(start)} bis ${f(end)}`;
  if (end) return `bis ${f(end)}`;
  if (start) return `ab ${f(start)}`;
  return "";
}

// „11.11.“ für Tage ohne Wochentag
export function fmtDay(iso: string): string {
  return new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
}

// Ganze Euro, deutsches Format („8.000 €“)
export function euro(n: number): string {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
}
