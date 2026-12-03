import "server-only";
import { addDays } from "./format";
import { GoogleError, googleAccount, listCalendars, listEvents } from "./google";
import type { CalEvent, CalendarInfo } from "./types";
import { fromZoned } from "./zeit";

export type KalenderLoad =
  | { state: "aus" }
  | { state: "fehler"; problem: string; reconnect: boolean }
  | { state: "ok"; email: string; calendars: CalendarInfo[]; events: CalEvent[]; failed: string[] };

export function problemText(err: unknown): { problem: string; reconnect: boolean } {
  if (err instanceof GoogleError && err.reconnect) {
    return { problem: "Google hat den Zugang beendet oder abgelehnt. Bitte neu verbinden.", reconnect: true };
  }
  console.error("Kalender:", err instanceof Error ? err.message : err);
  return { problem: "Google antwortet gerade nicht. Später noch einmal versuchen.", reconnect: false };
}

// Termine für die Tage first bis last (jeweils einschließlich). withOverlays: eingeblendete Kalender anderer mitladen.
export async function loadKalender(first: string, last: string, withOverlays: boolean): Promise<KalenderLoad> {
  const account = await googleAccount();
  if (!account) return { state: "aus" };
  try {
    const calendars = await listCalendars();
    const active = calendars.filter((c) => c.shown || (withOverlays && c.overlay));
    const { events, failed } = await listEvents(active, fromZoned(first), fromZoned(addDays(last, 1)));
    events.sort((a, b) => Number(b.allDay) - Number(a.allDay) || new Date(a.start).getTime() - new Date(b.start).getTime());
    return { state: "ok", email: account.email, calendars, events, failed };
  } catch (err) {
    return { state: "fehler", ...problemText(err) };
  }
}
