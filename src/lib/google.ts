import "server-only";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { rpConfig } from "./auth";
import { seal, unseal } from "./crypto";
import { db } from "./db";
import { TZ, addDays } from "./format";
import { getSetting, setSetting } from "./settings";
import type { CalEvent, CalendarInfo } from "./types";

// Google Kalender über die REST-Schnittstelle, ohne zusätzliche Bibliothek.
// Zugang: eigener OAuth-Client (Webanwendung) in einem eigenen Google-Cloud-Projekt.
// Client-ID und Secret trägt du in den Einstellungen ein, beides liegt verschlüsselt in der Datenbank.

export const GOOGLE_SCOPE = "https://www.googleapis.com/auth/calendar";
const API = "https://www.googleapis.com/calendar/v3";

export class GoogleError extends Error {
  constructor(
    public status: number,
    message: string,
    public reconnect = false,
  ) {
    super(message);
  }
}

type ClientSetting = { clientId: string; secret: string };
export type KalenderPrefs = { shown?: string[]; overlay?: string[] };

const g = globalThis as unknown as {
  meinOsGoogleToken?: { token: string; exp: number };
  meinOsGoogleCache?: Map<string, { exp: number; value: unknown }>;
};

function cache() {
  if (!g.meinOsGoogleCache) g.meinOsGoogleCache = new Map();
  return g.meinOsGoogleCache;
}

async function cached<T>(key: string, ms: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache().get(key);
  if (hit && hit.exp > Date.now()) return hit.value as T;
  const value = await fn();
  cache().set(key, { exp: Date.now() + ms, value });
  if (cache().size > 300) cache().clear();
  return value;
}

export function clearGoogleCache() {
  cache().clear();
}

export function redirectUri(): string {
  return `${rpConfig().origin}/api/google/callback`;
}

export async function googleClient(): Promise<{ clientId: string; clientSecret: string } | null> {
  const s = await getSetting<ClientSetting | null>("google_client", null);
  if (!s?.clientId || !s.secret) return null;
  return { clientId: s.clientId, clientSecret: unseal(s.secret) };
}

export async function googleClientId(): Promise<string | null> {
  const s = await getSetting<ClientSetting | null>("google_client", null);
  return s?.clientId ?? null;
}

export async function saveGoogleClient(clientId: string, clientSecret: string): Promise<void> {
  await setSetting("google_client", { clientId, secret: seal(clientSecret) });
}

// Nur lokal beim Entwickeln: Testdaten statt Google (DEV_KALENDER_FIXTURE = Pfad zu einer JSON-Datei).
type Fixture = { email: string; calendars: CalendarInfo[]; events: CalEvent[] };
const fx = globalThis as unknown as { meinOsFixture?: Fixture };
function fixture(): Fixture | null {
  const path = process.env.NODE_ENV === "development" ? process.env.DEV_KALENDER_FIXTURE : undefined;
  if (!path) return null;
  if (!fx.meinOsFixture) {
    const f = JSON.parse(readFileSync(path, "utf8")) as Fixture;
    f.events = f.events.map((e) => ({ ...e, movable: e.movable ?? e.writable, guests: e.guests ?? 0, recurring: e.recurring ?? false }));
    fx.meinOsFixture = f;
  }
  return fx.meinOsFixture;
}

export async function googleAccount(): Promise<{ email: string } | null> {
  const f = fixture();
  if (f) return { email: f.email };
  const { rows } = await db().query<{ email: string }>("SELECT email FROM google_accounts ORDER BY id LIMIT 1");
  return rows[0] ?? null;
}

export async function authUrl(state: string): Promise<string> {
  const c = await googleClient();
  if (!c) throw new Error("Google-Zugang fehlt noch");
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: GOOGLE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  }).toString();
  return u.toString();
}

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; scope?: string };

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reconnect = data.error === "invalid_grant" || data.error === "invalid_client" || data.error === "unauthorized_client";
    throw new GoogleError(res.status, data.error_description || data.error || "Google hat den Zugang abgelehnt", reconnect);
  }
  return data as TokenResponse;
}

async function accessToken(): Promise<string> {
  const t = g.meinOsGoogleToken;
  if (t && t.exp > Date.now()) return t.token;
  const c = await googleClient();
  if (!c) throw new GoogleError(0, "Google-Zugang fehlt noch", true);
  const { rows } = await db().query<{ refresh_token: string }>("SELECT refresh_token FROM google_accounts ORDER BY id LIMIT 1");
  if (!rows[0]) throw new GoogleError(0, "Nicht mit Google verbunden", true);
  const r = await tokenRequest({
    client_id: c.clientId,
    client_secret: c.clientSecret,
    refresh_token: unseal(rows[0].refresh_token),
    grant_type: "refresh_token",
  });
  g.meinOsGoogleToken = { token: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 };
  return r.access_token;
}

async function api<T>(path: string, init: { method?: string; body?: unknown; query?: Record<string, string> } = {}): Promise<T> {
  const token = await accessToken();
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) g.meinOsGoogleToken = undefined;
    throw new GoogleError(res.status, data?.error?.message || `Google antwortet mit ${res.status}`, res.status === 401);
  }
  return data as T;
}

// Rückweg von Google: Code gegen dauerhaften Zugang tauschen und das Konto merken
export async function connectWithCode(code: string): Promise<string> {
  const c = await googleClient();
  if (!c) throw new Error("Google-Zugang fehlt noch");
  const t = await tokenRequest({
    code,
    client_id: c.clientId,
    client_secret: c.clientSecret,
    redirect_uri: redirectUri(),
    grant_type: "authorization_code",
  });
  if (!t.refresh_token) throw new Error("Google hat keinen dauerhaften Zugang geliefert. Bitte noch einmal verbinden.");
  g.meinOsGoogleToken = { token: t.access_token, exp: Date.now() + (t.expires_in - 60) * 1000 };
  const primary = await api<{ id: string }>("/calendars/primary");
  const client = await db().connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM google_accounts");
    await client.query("INSERT INTO google_accounts (email, refresh_token, scope) VALUES ($1, $2, $3)", [
      primary.id,
      seal(t.refresh_token),
      t.scope ?? GOOGLE_SCOPE,
    ]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  clearGoogleCache();
  return primary.id;
}

export async function disconnectGoogle(): Promise<void> {
  const { rows } = await db().query<{ refresh_token: string }>("SELECT refresh_token FROM google_accounts");
  for (const r of rows) {
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(unseal(r.refresh_token))}`, {
        method: "POST",
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      // Widerruf ist freundlich, aber nicht nötig: Ohne Token in der Datenbank kommt das OS nicht mehr ran.
    }
  }
  await db().query("DELETE FROM google_accounts");
  g.meinOsGoogleToken = undefined;
  clearGoogleCache();
}

// ---------- Kalender ----------

type GCal = {
  id: string;
  summary?: string;
  summaryOverride?: string;
  backgroundColor?: string;
  primary?: boolean;
  accessRole: string;
  hidden?: boolean;
};

// Kalender einer anderen Person: E-Mail-Adresse, nicht der eigene, kein Gruppenkalender
function isPerson(c: GCal): boolean {
  return !c.primary && c.id.includes("@") && !c.id.endsWith(".calendar.google.com");
}

function calName(c: GCal): string {
  if (c.primary) return "Mein Kalender";
  const name = c.summaryOverride || c.summary || c.id;
  if (isPerson(c) && name === c.id) {
    const local = c.id.split("@")[0];
    return local.charAt(0).toUpperCase() + local.slice(1);
  }
  return name;
}

export async function listCalendars(): Promise<CalendarInfo[]> {
  const f = fixture();
  if (f) {
    const prefs = await getSetting<KalenderPrefs>("kalender", {});
    return f.calendars.map((c) => ({
      ...c,
      shown: c.person ? false : prefs.shown ? prefs.shown.includes(c.id) : true,
      overlay: c.person ? (prefs.overlay ?? []).includes(c.id) : false,
    }));
  }
  const [list, prefs] = await Promise.all([
    cached("calendars", 5 * 60_000, () => api<{ items?: GCal[] }>("/users/me/calendarList", { query: { maxResults: "250" } })),
    getSetting<KalenderPrefs>("kalender", {}),
  ]);
  const cals = (list.items ?? [])
    .filter((c) => !c.hidden || c.primary)
    .map((c): CalendarInfo => {
      const person = isPerson(c);
      return {
        id: c.id,
        name: calName(c),
        color: c.backgroundColor || "#8a8a8a",
        primary: !!c.primary,
        person,
        writable: c.accessRole === "owner" || c.accessRole === "writer",
        shown: person ? false : prefs.shown ? prefs.shown.includes(c.id) : true,
        overlay: person ? (prefs.overlay ?? []).includes(c.id) : false,
      };
    });
  const rank = (c: CalendarInfo) => (c.primary ? 0 : c.person ? 2 : 1);
  return cals.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "de"));
}

type GEvent = {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  eventType?: string;
  start: { date?: string; dateTime?: string };
  end: { date?: string; dateTime?: string };
  colorId?: string;
  locked?: boolean;
  guestsCanModify?: boolean;
  recurringEventId?: string;
  organizer?: { self?: boolean };
  attendees?: { self?: boolean; resource?: boolean; responseStatus?: string }[];
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
};

// Farben, die Google im Kalender für einzelne Termine zeigt (colorId 1 bis 11).
// Die Schnittstelle liefert dafür noch die alte Pastell-Palette, deshalb hier die aktuellen Werte.
const EVENT_COLORS: Record<string, string> = {
  "1": "#7986cb", // Lavendel
  "2": "#33b679", // Salbei
  "3": "#8e24aa", // Traube
  "4": "#e67c73", // Flamingo
  "5": "#f6bf26", // Banane
  "6": "#f4511e", // Mandarine
  "7": "#039be5", // Pfau
  "8": "#616161", // Grafit
  "9": "#3f51b5", // Heidelbeere
  "10": "#0b8043", // Basilikum
  "11": "#d50000", // Tomate
};

const RESPONSES = new Set(["accepted", "declined", "tentative", "needsAction"]);

// Diese Termine lässt Google ändern: normale Termine, Fokuszeit und Abwesenheit. Geburtstage und Termine aus Gmail nicht.
const MOVABLE_TYPES = new Set(["", "default", "focusTime", "outOfOffice"]);

function canMove(e: GEvent, c: { writable: boolean; person: boolean }): boolean {
  if (!c.writable || c.person || e.locked) return false;
  if (!MOVABLE_TYPES.has(e.eventType ?? "")) return false;
  // Einladung von jemand anderem: nur, wenn der Organisator Gästen das Ändern erlaubt
  return e.organizer?.self !== false || !!e.guestsCanModify;
}

const guestCount = (e: GEvent) => (e.attendees ?? []).filter((a) => !a.self && !a.resource).length;

function mapEvent(e: GEvent, c: CalendarInfo): CalEvent {
  const allDay = !!e.start.date;
  const own = e.attendees?.find((a) => a.self)?.responseStatus ?? "";
  const meet = e.hangoutLink || e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri || "";
  return {
    id: e.id,
    calendarId: c.id,
    calendarName: c.name,
    color: (e.colorId && EVENT_COLORS[e.colorId]) || c.color,
    person: c.person,
    primary: c.primary && !e.colorId,
    writable: c.writable && !c.person,
    title: e.summary?.trim() || (c.person ? "Belegt" : "(ohne Titel)"),
    start: allDay ? e.start.date! : e.start.dateTime!,
    end: allDay ? e.end.date ?? addDays(e.start.date!, 1) : e.end.dateTime ?? e.start.dateTime!,
    allDay,
    location: e.location ?? "",
    description: e.description ?? "",
    htmlLink: e.htmlLink ?? "",
    meetLink: meet,
    busyOnly: false,
    movable: canMove(e, c),
    guests: guestCount(e),
    recurring: !!e.recurringEventId,
    response: (RESPONSES.has(own) ? own : "") as CalEvent["response"],
  };
}

async function eventsFor(c: CalendarInfo, from: Date, to: Date): Promise<CalEvent[]> {
  try {
    const items: GEvent[] = [];
    let pageToken: string | undefined;
    do {
      const r = await api<{ items?: GEvent[]; nextPageToken?: string }>(`/calendars/${encodeURIComponent(c.id)}/events`, {
        query: {
          timeMin: from.toISOString(),
          timeMax: to.toISOString(),
          singleEvents: "true",
          orderBy: "startTime",
          maxResults: "250",
          ...(pageToken ? { pageToken } : {}),
        },
      });
      items.push(...(r.items ?? []));
      pageToken = r.nextPageToken;
    } while (pageToken && items.length < 1000);
    return items
      .filter((e) => e.status !== "cancelled" && e.eventType !== "workingLocation" && (e.start.date || e.start.dateTime))
      .map((e) => mapEvent(e, c));
  } catch (err) {
    // Fremde Kalender ohne Detailfreigabe: dann wenigstens „belegt“ zeigen
    if (err instanceof GoogleError && (err.status === 403 || err.status === 404) && c.person) {
      const fb = await api<{ calendars?: Record<string, { busy?: { start: string; end: string }[] }> }>("/freeBusy", {
        method: "POST",
        body: { timeMin: from.toISOString(), timeMax: to.toISOString(), timeZone: TZ, items: [{ id: c.id }] },
      });
      return (fb.calendars?.[c.id]?.busy ?? []).map((b, i) => ({
        id: `busy-${i}-${b.start}`,
        calendarId: c.id,
        calendarName: c.name,
        color: c.color,
        person: true,
        writable: false,
        title: "Belegt",
        start: b.start,
        end: b.end,
        allDay: false,
        location: "",
        description: "",
        htmlLink: "",
        meetLink: "",
        busyOnly: true,
        movable: false,
        guests: 0,
        recurring: false,
        response: "" as const,
      }));
    }
    throw err;
  }
}

// Termine mehrerer Kalender. Fällt ein einzelner Kalender aus, steht er in failed; nur Zugangsfehler brechen ab.
export async function listEvents(cals: CalendarInfo[], from: Date, to: Date): Promise<{ events: CalEvent[]; failed: string[] }> {
  const f = fixture();
  if (f) {
    const ids = new Set(cals.map((c) => c.id));
    const fromDay = from.toISOString().slice(0, 10);
    const toDay = to.toISOString().slice(0, 10);
    const events = f.events.filter((e) =>
      ids.has(e.calendarId) &&
      (e.allDay ? e.end > fromDay && e.start <= toDay : new Date(e.end) > from && new Date(e.start) < to),
    );
    return { events, failed: [] };
  }
  const failed: string[] = [];
  const parts = await Promise.all(
    cals.map((c) =>
      cached(`events:${c.id}:${from.toISOString()}:${to.toISOString()}`, 60_000, () => eventsFor(c, from, to)).catch((err) => {
        if (err instanceof GoogleError && err.reconnect) throw err;
        console.error(`Kalender ${c.id}:`, err instanceof Error ? err.message : err);
        failed.push(c.name);
        return [] as CalEvent[];
      }),
    ),
  );
  return { events: parts.flat(), failed };
}

export type NewEvent = {
  calendarId: string;
  title: string;
  date: string;
  start: string; // HH:MM
  end: string; // HH:MM
  endDate: string; // für Termine über Mitternacht
  allDay: boolean;
  location: string;
  notes: string;
  meet: boolean;
  guests: string[];
};

export async function createEvent(n: NewEvent): Promise<void> {
  const f = fixture();
  if (f) {
    const cal = f.calendars.find((c) => c.id === n.calendarId)!;
    const tz = "+08:00";
    f.events.push({
      id: randomUUID(), calendarId: cal.id, calendarName: cal.name, color: cal.color, person: false, writable: true, title: n.title,
      start: n.allDay ? n.date : `${n.date}T${n.start}:00${tz}`, end: n.allDay ? addDays(n.endDate, 1) : `${n.endDate}T${n.end}:00${tz}`,
      allDay: n.allDay, location: n.location, description: n.notes, htmlLink: "", meetLink: n.meet ? "https://meet.google.com/test" : "", busyOnly: false,
      movable: true, guests: n.guests.length, recurring: false, response: "",
    });
    return;
  }
  const body: Record<string, unknown> = { summary: n.title };
  if (n.location) body.location = n.location;
  if (n.notes) body.description = n.notes;
  if (n.allDay) {
    body.start = { date: n.date };
    body.end = { date: addDays(n.endDate, 1) };
  } else {
    body.start = { dateTime: `${n.date}T${n.start}:00`, timeZone: TZ };
    body.end = { dateTime: `${n.endDate}T${n.end}:00`, timeZone: TZ };
  }
  if (n.guests.length) body.attendees = n.guests.map((email) => ({ email }));
  if (n.meet) body.conferenceData = { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } };
  await api(`/calendars/${encodeURIComponent(n.calendarId)}/events`, {
    method: "POST",
    body,
    query: { conferenceDataVersion: "1", sendUpdates: n.guests.length ? "all" : "none" },
  });
  clearGoogleCache();
}

export async function deleteEvent(calendarId: string, eventId: string): Promise<void> {
  const f = fixture();
  if (f) {
    f.events = f.events.filter((e) => !(e.calendarId === calendarId && e.id === eventId));
    return;
  }
  await api(`/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`, {
    method: "DELETE",
    query: { sendUpdates: "all" },
  });
  clearGoogleCache();
}

export type EventMove = {
  calendarId: string;
  eventId: string;
  allDay: boolean;
  start: string; // ganztägig: JJJJ-MM-TT, sonst Zeitpunkt (ISO)
  end: string; // ganztägig: Tag nach dem letzten Tag
  notify: boolean; // Gäste per Mail über die neue Zeit informieren
};

// Termin auf eine neue Zeit oder einen anderen Tag legen. Bei Serien nur diesen einen Termin.
export async function moveEvent(m: EventMove): Promise<void> {
  const f = fixture();
  if (f) {
    const ev = f.events.find((e) => e.calendarId === m.calendarId && e.id === m.eventId);
    if (!ev || !ev.movable) throw new Error("Diesen Termin kann ich nicht verschieben");
    if (ev.allDay !== m.allDay) throw new Error("Ganztägig und mit Uhrzeit lässt sich hier nicht tauschen");
    if (m.allDay) {
      ev.start = m.start;
      ev.end = m.end;
    } else {
      // wie Google: Zeitpunkt in der Zeitzone des Termins
      const fmt = (iso: string) => {
        const z = new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 19);
        return `${z}+08:00`;
      };
      ev.start = fmt(m.start);
      ev.end = fmt(m.end);
    }
    return;
  }
  const path = `/calendars/${encodeURIComponent(m.calendarId)}/events/${encodeURIComponent(m.eventId)}`;
  const e = await api<GEvent & { start: { timeZone?: string }; end: { timeZone?: string } }>(path);
  if (!canMove(e, { writable: true, person: false })) throw new Error("Diesen Termin kann nur die Person verschieben, die eingeladen hat");
  if (!!e.start.date !== m.allDay) throw new Error("Ganztägig und mit Uhrzeit lässt sich hier nicht tauschen");
  const body = m.allDay
    ? { start: { date: m.start }, end: { date: m.end } }
    : {
        start: { dateTime: m.start, timeZone: e.start.timeZone || TZ },
        end: { dateTime: m.end, timeZone: e.end.timeZone || e.start.timeZone || TZ },
      };
  await api(path, { method: "PATCH", body, query: { sendUpdates: m.notify && guestCount(e) > 0 ? "all" : "none" } });
  clearGoogleCache();
}
