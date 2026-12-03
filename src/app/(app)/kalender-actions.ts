"use server";

import { hasSession } from "@/lib/auth";
import {
  GoogleError,
  createEvent,
  deleteEvent,
  disconnectGoogle,
  listCalendars,
  moveEvent,
  saveGoogleClient,
  type KalenderPrefs,
} from "@/lib/google";
import { addDays } from "@/lib/format";
import { getSetting, setSetting } from "@/lib/settings";

// Jede Aktion prüft die Sitzung selbst: Server Actions sind von außen aufrufbar.
async function requireSession() {
  if (!(await hasSession())) throw new Error("Nicht angemeldet");
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function saveGoogleClientAction(clientId: string, clientSecret: string) {
  await requireSession();
  const id = text(clientId, 300);
  const secret = text(clientSecret, 300);
  if (!id.endsWith(".apps.googleusercontent.com")) throw new Error("Die Client-ID endet auf .apps.googleusercontent.com");
  if (secret.length < 10) throw new Error("Der Clientschlüssel fehlt");
  await saveGoogleClient(id, secret);
}

export async function disconnectGoogleAction() {
  await requireSession();
  await disconnectGoogle();
}

async function updatePrefs(fn: (p: KalenderPrefs, ids: { all: string[] }) => KalenderPrefs) {
  const cals = await listCalendars();
  const prefs = await getSetting<KalenderPrefs>("kalender", {});
  const shown = prefs.shown ?? cals.filter((c) => c.shown).map((c) => c.id);
  await setSetting("kalender", fn({ shown, overlay: prefs.overlay ?? [] }, { all: cals.map((c) => c.id) }));
}

export async function setCalendarShown(id: string, shown: boolean) {
  await requireSession();
  await updatePrefs((p, { all }) => {
    if (!all.includes(id)) throw new Error("Unbekannter Kalender");
    const set = new Set(p.shown);
    if (shown) set.add(id);
    else set.delete(id);
    return { ...p, shown: [...set] };
  });
}

export async function setOverlay(id: string, on: boolean) {
  await requireSession();
  await updatePrefs((p, { all }) => {
    if (!all.includes(id)) throw new Error("Unbekannter Kalender");
    const set = new Set(p.overlay);
    if (on) set.add(id);
    else set.delete(id);
    return { ...p, overlay: [...set] };
  });
}

export type NewEventInput = {
  calendarId: string;
  title: string;
  date: string;
  endDate?: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string;
  notes: string;
  meet: boolean;
  guests: string;
};

async function createCalendarEventInner(input: NewEventInput) {
  await requireSession();
  const title = text(input.title, 300);
  if (!title) throw new Error("Titel fehlt");
  if (!DATE.test(input.date)) throw new Error("Datum fehlt");
  const endDate = input.endDate && DATE.test(input.endDate) ? input.endDate : input.date;
  if (endDate < input.date) throw new Error("Das Ende liegt vor dem Beginn");
  if (!input.allDay) {
    if (!TIME.test(input.start) || !TIME.test(input.end)) throw new Error("Uhrzeit fehlt");
    if (endDate === input.date && input.end <= input.start) throw new Error("Das Ende liegt vor dem Beginn");
  }
  const cals = await listCalendars();
  const cal = input.calendarId ? cals.find((c) => c.id === input.calendarId) : cals.find((c) => c.primary);
  if (!cal || !cal.writable || cal.person) throw new Error("In diesen Kalender kann ich nicht eintragen");
  const guests = text(input.guests, 2000)
    .split(/[\s,;]+/)
    .filter(Boolean);
  const bad = guests.find((g) => !EMAIL.test(g));
  if (bad) throw new Error(`Keine gültige Adresse: ${bad}`);
  await createEvent({
    calendarId: cal.id,
    title,
    date: input.date,
    endDate,
    start: input.start,
    end: input.end,
    allDay: !!input.allDay,
    location: text(input.location, 500),
    notes: text(input.notes, 5000),
    meet: !!input.meet,
    guests: guests.slice(0, 50),
  });
}

async function deleteCalendarEventInner(calendarId: string, eventId: string) {
  await requireSession();
  const cal = (await listCalendars()).find((c) => c.id === calendarId);
  if (!cal || !cal.writable || cal.person) throw new Error("Diesen Termin kann ich nicht löschen");
  if (typeof eventId !== "string" || !eventId || eventId.length > 300) throw new Error("Unbekannter Termin");
  await deleteEvent(cal.id, eventId);
}

export type MoveInput = { calendarId: string; eventId: string; allDay: boolean; start: string; end: string; notify: boolean };

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

async function moveCalendarEventInner(m: MoveInput) {
  await requireSession();
  const cal = (await listCalendars()).find((c) => c.id === m.calendarId);
  if (!cal || !cal.writable || cal.person) throw new Error("Diesen Termin kann ich nicht verschieben");
  if (typeof m.eventId !== "string" || !m.eventId || m.eventId.length > 300) throw new Error("Unbekannter Termin");
  if (m.allDay) {
    if (!DATE.test(m.start) || !DATE.test(m.end) || m.end <= m.start) throw new Error("Ungültige Tage");
    if (m.end > addDays(m.start, 366)) throw new Error("Ein Termin kann höchstens ein Jahr lang sein");
  } else {
    if (!ISO.test(m.start) || !ISO.test(m.end)) throw new Error("Ungültige Uhrzeit");
    const s = new Date(m.start).getTime();
    const e = new Date(m.end).getTime();
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) throw new Error("Das Ende liegt vor dem Beginn");
    if (e - s > 31 * 86_400_000) throw new Error("Ein Termin mit Uhrzeit kann höchstens einen Monat lang sein");
  }
  await moveEvent({ calendarId: cal.id, eventId: m.eventId, allDay: !!m.allDay, start: m.start, end: m.end, notify: !!m.notify });
}

export type ActionResult = { ok: true } | { ok: false; error: string };

// Erwartbare Fehler als Rückgabewert (Next zeigt Ausnahmetexte in Produktion nicht an)
async function wrap(fn: () => Promise<void>): Promise<ActionResult> {
  try {
    await fn();
    return { ok: true };
  } catch (err) {
    console.error("Kalender:", err);
    return { ok: false, error: err instanceof Error && !(err instanceof GoogleError) ? err.message : "Google hat das nicht angenommen. Später noch einmal versuchen." };
  }
}

export async function createCalendarEvent(input: NewEventInput): Promise<ActionResult> {
  return wrap(() => createCalendarEventInner(input));
}

export async function deleteCalendarEvent(calendarId: string, eventId: string): Promise<ActionResult> {
  return wrap(() => deleteCalendarEventInner(calendarId, eventId));
}

export async function moveCalendarEvent(input: MoveInput): Promise<ActionResult> {
  return wrap(() => moveCalendarEventInner(input));
}
