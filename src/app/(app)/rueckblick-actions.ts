"use server";

import { hasSession } from "@/lib/auth";
import { currentWeek, generateReview, saveReviewPrefs } from "@/lib/rueckblick";
import { weekStart } from "@/lib/zeit";

// Claudes Wochenrückblick. Die eigene Reflexion liegt seit 29.11.2026 im Tresor des Journals (journal-actions.ts).

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const WEEK = /^\d{4}-\d{2}-\d{2}$/;

// Rückblick jetzt schreiben oder neu schreiben (Standard: laufende Woche)
export async function writeReviewNow(week?: string): Promise<Result> {
  if (!(await hasSession())) return { ok: false, error: "Nicht angemeldet" };
  const start = week && WEEK.test(week) ? weekStart(week) : currentWeek();
  if (start > currentWeek()) return { ok: false, error: "Diese Woche hat noch nicht angefangen." };
  const r = await generateReview(start);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

export async function saveReviewSettings(input: { on: boolean; time: string }): Promise<Result> {
  if (!(await hasSession())) return { ok: false, error: "Nicht angemeldet" };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) return { ok: false, error: "Uhrzeit im Format 19:00" };
  await saveReviewPrefs({ on: !!input.on, time: input.time });
  return { ok: true };
}
