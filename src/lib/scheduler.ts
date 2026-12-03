import "server-only";
import { todaysTasks } from "./data";
import { focusHoldsPush } from "./focus";
import { addDays, todayISO } from "./format";
import { listHabits } from "./habits";
import { habitMeta, isoWeekday, streak } from "./habits-shared";
import { decisionCount, listDecisions } from "./inbox";
import { journalPrefs, todayCheckin } from "./journal";
import { loadKalender } from "./kalender-data";
import { nightSummary } from "./nachtschicht";
import { maybeSyncPipeline } from "./pipeline";
import { pushPrefs, sendPush } from "./push";
import { currentWeek, generateReview, getReview, isSunday, reviewPrefs } from "./rueckblick";
import { getSetting, setSetting } from "./settings";
import { eventTimeLabel, fromZoned, hhmm, zoned } from "./zeit";
import { PROFIL } from "@/profil";

// Zeitplan im Server: jede Minute prüfen, ob Morgen-Push oder ein Entscheidungsfenster dran ist.
type State = { morning?: string; windows?: Record<string, string[]>; held?: boolean; review?: string; habits?: Record<string, string[]> };

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

async function morningText(): Promise<{ title: string; body: string }> {
  const today = todayISO();
  const [kal, prio, decisions, night] = await Promise.all([loadKalender(today, today, false), todaysTasks(20), decisionCount(), nightSummary().catch(() => "")]);
  const parts: string[] = [];
  if (night) parts.push(night);
  if (kal.state === "ok") {
    const timed = kal.events.filter((e) => !e.allDay && e.response !== "declined");
    if (timed.length) parts.push(`${timed.length === 1 ? "1 Termin" : `${timed.length} Termine`}, erster ${eventTimeLabel(timed[0]).split(" bis ")[0]}: ${timed[0].title}`);
    else parts.push("keine Termine");
  }
  if (prio.length) parts.push(`${prio.length} Prio-${prio.length === 1 ? "Aufgabe" : "Aufgaben"}`);
  if (decisions) parts.push(`${decisions} ${decisions === 1 ? "Entscheidung wartet" : "Entscheidungen warten"}`);
  return { title: `Guten Morgen, ${PROFIL.name}`, body: parts.join(" · ") || "Heute ist alles frei." };
}

async function windowText(): Promise<{ title: string; body: string } | null> {
  const d = (await listDecisions()).filter((x) => x.needsYou);
  const n = d.length;
  if (!n) return null;
  const blocked = d.filter((x) => x.blocked).length;
  return {
    title: n === 1 ? "1 Entscheidung wartet" : `${n} Entscheidungen warten`,
    body: [
      blocked ? `${blocked} davon blockiert` : "",
      ...d.slice(0, 3).map((x) => x.title),
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

export async function tick(now = new Date()): Promise<void> {
  const prefs = await pushPrefs();
  const state = await getSetting<State>("push_state", {});
  const z = zoned(now);
  let changed = false;

  // Zurückgehaltene Meldung nachreichen, sobald kein Fokus mehr läuft. Der Timer endet auch ohne
  // Pause-Knopf, wenn die Aufgabe abgehakt wird (Trigger in Migration 034), dann ruft niemand releaseHeld.
  if (state.held && !(await focusHoldsPush())) {
    state.held = false;
    changed = true;
    const t = await windowText();
    if (t) await sendPush({ ...t, url: "/inbox", tag: "fenster" });
  }

  if (prefs.morningOn) {
    const m = toMin(prefs.morning);
    if (state.morning !== z.date && z.minutes >= m && z.minutes - m < 120) {
      state.morning = z.date;
      changed = true;
      const t = await morningText();
      // Fehlt der Check-in für heute, öffnet der Morgen-Push direkt das Journal
      const checkin = (await journalPrefs()).pushCheckin && !(await todayCheckin(z.date).catch(() => ({ done: true }))).done;
      await sendPush({ ...t, url: checkin ? "/journal/checkin" : "/", tag: "morgen" });
    }
  }

  if (prefs.windowsOn) {
    const sentToday = state.windows?.[z.date] ?? [];
    for (const w of prefs.windows) {
      const m = toMin(w);
      if (sentToday.includes(w) || z.minutes < m || z.minutes - m >= 60) continue;
      sentToday.push(w);
      changed = true;
      if (await focusHoldsPush()) {
        state.held = true; // im Fokus nicht stören, danach nachreichen
        continue;
      }
      const t = await windowText();
      if (t) await sendPush({ ...t, url: "/inbox", tag: "fenster" });
    }
    // nur heute und gestern merken
    state.windows = { [z.date]: sentToday, ...(state.windows?.[addDays(z.date, -1)] ? { [addDays(z.date, -1)]: state.windows[addDays(z.date, -1)] } : {}) };
  }

  // Wochenrückblick: sonntags ab der eingestellten Uhrzeit, einmal pro Woche
  const review = await reviewPrefs();
  if (review.on && isSunday(z.date)) {
    const m = toMin(review.time);
    const week = currentWeek(now);
    if (state.review !== week && z.minutes >= m && z.minutes - m < 180) {
      state.review = week; // vor dem Schreiben merken, damit der nächste Takt nicht doppelt startet
      changed = true;
      // Claude braucht etwas länger als einen Takt, deshalb nicht abwarten
      void writeWeeklyReview(week, now).catch((err) => console.error("Rückblick:", err instanceof Error ? err.message : err));
    }
  }

  if (await habitReminders(z, state)) changed = true;

  if (changed) await setSetting("push_state", state);
}

// Habit-Erinnerungen (Karte 144): je Habit zu den eingestellten Uhrzeiten an den gewählten Tagen.
// Bis zu einer Stunde später wird nachgereicht (Neustart, Fokus). Im Fokus wartet die Meldung, bis er endet.
const HABIT_LATE_MIN = 60;

async function habitReminders(z: { date: string; minutes: number }, state: State): Promise<boolean> {
  const habits = (await listHabits(z.date)).filter((h) => h.reminder);
  const sent = state.habits?.[z.date] ?? [];
  const before = sent.length;
  const weekday = isoWeekday(z.date);
  let focus: boolean | null = null;
  for (const h of habits) {
    const r = h.reminder!;
    if (!r.days.includes(weekday)) continue;
    for (const t of r.times) {
      const key = `${h.id}@${t}`;
      const m = toMin(t);
      if (sent.includes(key) || z.minutes < m || z.minutes - m >= HABIT_LATE_MIN) continue;
      if (r.skipDone && h.checks.includes(z.date)) {
        sent.push(key); // schon erledigt, heute nicht mehr erinnern
        continue;
      }
      focus ??= await focusHoldsPush();
      if (focus) continue;
      sent.push(key);
      const s = streak(h.checks, z.date);
      const body = [habitMeta(h), s > 0 ? `${s} ${s === 1 ? "Tag" : "Tage"} in Serie` : ""].filter(Boolean).join(" · ");
      await sendPush({ title: h.title, body: body || "Zeit für dein Habit", url: "/habits", tag: `habit-${h.id}` });
    }
  }
  if (sent.length === before && state.habits && Object.keys(state.habits).length === 1 && state.habits[z.date]) return false;
  // nur heute merken
  state.habits = { [z.date]: sent };
  return true;
}

async function writeWeeklyReview(week: string, now: Date): Promise<void> {
  const existing = await getReview(week);
  if (existing?.text && zoned(new Date(existing.updatedAt)).date === zoned(now).date) return; // heute schon von Hand geschrieben
  const r = await generateReview(week, now);
  if (r.ok) await sendPush({ title: "Wochenrückblick fertig, Zeit für deine Reflexion", body: r.review.text?.saetze[0] ?? "", url: "/rueckblicke", tag: "rueckblick" });
  else await sendPush({ title: "Wochenrückblick nicht geschrieben", body: r.error, url: "/rueckblicke", tag: "rueckblick" });
}

// Nach einem Fokus: zurückgehaltene Fenster-Meldung nachreichen
export async function releaseHeld(): Promise<void> {
  const state = await getSetting<State>("push_state", {});
  if (!state.held) return;
  state.held = false;
  await setSetting("push_state", state);
  const t = await windowText();
  if (t) await sendPush({ ...t, url: "/inbox", tag: "fenster" });
}

// Sofort-Meldung, wenn eine Session blockiert ist (nur wenn eingeschaltet und kein Fokus läuft)
export async function notifyBlocked(title: string): Promise<void> {
  const prefs = await pushPrefs();
  if (!prefs.urgent) return;
  if (await focusHoldsPush()) {
    const state = await getSetting<State>("push_state", {});
    state.held = true;
    await setSetting("push_state", state);
    return;
  }
  await sendPush({ title: "Claude wartet auf dich", body: title || "Eine Session braucht eine Entscheidung.", url: "/inbox", tag: "blockiert" });
}

// Nächstes Entscheidungsfenster ab jetzt (für „Später“ und die Anzeige)
export async function nextWindow(now = new Date()): Promise<{ label: string; at: Date } | null> {
  const prefs = await pushPrefs();
  if (!prefs.windows.length) return null;
  const z = zoned(now);
  const sorted = [...prefs.windows].sort((a, b) => toMin(a) - toMin(b));
  for (const w of sorted) if (toMin(w) > z.minutes) return { label: w, at: fromZoned(z.date, toMin(w)) };
  const tomorrow = addDays(z.date, 1);
  return { label: `morgen ${sorted[0]}`, at: fromZoned(tomorrow, toMin(sorted[0])) };
}

const g = globalThis as unknown as { meinOsScheduler?: ReturnType<typeof setInterval> };

export function startScheduler(): void {
  if (g.meinOsScheduler) return;
  const run = () => {
    tick().catch((err) => console.error("Zeitplan:", err instanceof Error ? err.message : err));
    // Pipeline aus Notion spiegeln, unabhängig vom Push (prüft selbst, ob 30 Minuten um sind)
    if (PROFIL.module.pipeline) maybeSyncPipeline().catch((err) => console.error("Pipeline:", err instanceof Error ? err.message : err));
  };
  g.meinOsScheduler = setInterval(run, 60_000);
  setTimeout(run, 15_000);
  console.log(`[zeitplan] läuft (${hhmm(zoned(new Date()).minutes)} Ortszeit)`);
}
