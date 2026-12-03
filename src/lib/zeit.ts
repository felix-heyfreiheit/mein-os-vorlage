// Zeitrechnung für den Kalender: Wanduhrzeit in deiner Zeitzone (TZ) und Zeitpunkte hin und zurück.
// Läuft auf Server und im Browser gleich, weil die Zeitzone immer fest mitgegeben wird.
import { TZ, addDays } from "./format";
import { PROFIL } from "@/profil";

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// Tag (JJJJ-MM-TT) und Minuten seit Mitternacht in TZ
export function zoned(d: Date): { date: string; minutes: number } {
  const p: Record<string, string> = {};
  for (const part of partsFmt.formatToParts(d)) p[part.type] = part.value;
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

function offsetMs(at: number): number {
  const z = zoned(new Date(at));
  const [y, m, d] = z.date.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 0, z.minutes) - Math.floor(at / 60000) * 60000;
}

// Wanduhrzeit in TZ als Zeitpunkt
export function fromZoned(date: string, minutes = 0): Date {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let t = guess - offsetMs(guess);
  t = guess - offsetMs(t); // zweiter Durchgang für Zeitumstellungen
  return new Date(t);
}

export function weekStart(iso: string): string {
  const wd = new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 = Sonntag
  return addDays(iso, -((wd + 6) % 7));
}

export function isoWeek(iso: string): number {
  const [y, m, day] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1, day));
  const wd = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - wd); // Donnerstag dieser Woche entscheidet über das Jahr
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.ceil(((d.getTime() - yearStart) / 86400000 + 1) / 7);
}

export function hhmm(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function dayParts(iso: string): { weekday: string; day: string; long: string } {
  const d = new Date(`${iso}T12:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("de-DE", { ...o, timeZone: "UTC" }).format(d);
  return {
    weekday: f({ weekday: "short" }).replace(".", ""),
    day: f({ day: "numeric" }).replace(".", ""),
    long: f({ weekday: "long", day: "numeric", month: "long" }),
  };
}

// „09:00 bis 10:30“, „ganztägig“ oder mit Datum, wenn der Termin über Tage geht
export function eventTimeLabel(ev: { start: string; end: string; allDay: boolean }): string {
  if (ev.allDay) {
    const last = addDays(ev.end, -1);
    if (last === ev.start) return "ganztägig";
    return `ganztägig, ${dayParts(ev.start).long} bis ${dayParts(last).long}`;
  }
  const s = zoned(new Date(ev.start));
  const e = zoned(new Date(ev.end));
  if (s.date === e.date || (e.minutes === 0 && addDays(s.date, 1) === e.date)) return `${hhmm(s.minutes)} bis ${hhmm(e.minutes)}`;
  return `${dayParts(s.date).long}, ${hhmm(s.minutes)} bis ${dayParts(e.date).long}, ${hhmm(e.minutes)}`;
}

// Zweite Zeitzone im Kalender (Heimat aus src/profil.ts). Die erste ist der aktuelle Standort (TZ).
export const HOME_TZ = PROFIL.heimatZeitzone;

const PLACES: Record<string, { flag: string; land: string }> = {
  "Europe/Berlin": { flag: "🇩🇪", land: "Deutschland" },
  "Asia/Makassar": { flag: "🇮🇩", land: "Indonesien" },
  "Asia/Jakarta": { flag: "🇮🇩", land: "Indonesien" },
  "Asia/Bangkok": { flag: "🇹🇭", land: "Thailand" },
  "Asia/Ho_Chi_Minh": { flag: "🇻🇳", land: "Vietnam" },
  "Asia/Singapore": { flag: "🇸🇬", land: "Singapur" },
  "Asia/Kuala_Lumpur": { flag: "🇲🇾", land: "Malaysia" },
  "Asia/Manila": { flag: "🇵🇭", land: "Philippinen" },
  "Asia/Tokyo": { flag: "🇯🇵", land: "Japan" },
  "Asia/Dubai": { flag: "🇦🇪", land: "Emirate" },
  "Europe/Lisbon": { flag: "🇵🇹", land: "Portugal" },
  "Europe/Madrid": { flag: "🇪🇸", land: "Spanien" },
  "Atlantic/Canary": { flag: "🇪🇸", land: "Kanaren" },
  "Europe/Vienna": { flag: "🇦🇹", land: "Österreich" },
  "Europe/Zurich": { flag: "🇨🇭", land: "Schweiz" },
  "Europe/London": { flag: "🇬🇧", land: "England" },
  "America/New_York": { flag: "🇺🇸", land: "USA" },
  "America/Mexico_City": { flag: "🇲🇽", land: "Mexiko" },
  "Australia/Sydney": { flag: "🇦🇺", land: "Australien" },
};

// Flagge, Land und Abstand zu UTC („GMT+8“) einer Zeitzone
export function placeOf(tz: string, at: Date): { flag: string; land: string; offset: string } {
  const p = PLACES[tz] ?? { flag: "🌐", land: tz.split("/").pop()!.replace(/_/g, " ") };
  const offset =
    new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(at).find((x) => x.type === "timeZoneName")
      ?.value ?? "";
  return { ...p, offset };
}

// Welche Uhrzeit ist in tz, wenn es am Tag date in TZ minutes nach Mitternacht ist
export function clockIn(tz: string, date: string, minutes: number): string {
  return new Intl.DateTimeFormat("de-DE", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(fromZoned(date, minutes));
}
