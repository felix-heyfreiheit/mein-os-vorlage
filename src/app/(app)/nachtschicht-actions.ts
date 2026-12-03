"use server";

import { hasSession } from "@/lib/auth";
import { saveNightSettings, triggerNight } from "@/lib/nachtschicht";

type Result = { ok: true } | { ok: false; error: string };

export async function saveNight(input: { on: boolean; time: string; max: number }): Promise<Result> {
  if (!(await hasSession())) return { ok: false, error: "Nicht angemeldet" };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) return { ok: false, error: "Uhrzeit im Format 00:30" };
  const max = Number(input.max);
  if (!Number.isInteger(max) || max < 1 || max > 12) return { ok: false, error: "Zwischen 1 und 12 Karten pro Nacht" };
  await saveNightSettings({ on: !!input.on, time: input.time, max });
  return { ok: true };
}

export async function startNightNow(): Promise<Result> {
  if (!(await hasSession())) return { ok: false, error: "Nicht angemeldet" };
  await triggerNight();
  return { ok: true };
}
