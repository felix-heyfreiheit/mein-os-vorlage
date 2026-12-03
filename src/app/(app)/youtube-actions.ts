"use server";

import { hasSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { createVideo, deleteVideo, saveYoutubeGoal, updateVideo, type VideoPatch } from "@/lib/youtube";
import type { YoutubeGoal } from "@/lib/youtube-shared";

// YouTube-Studio. Erwartbare Fehler als Rückgabewert (Next zeigt Ausnahmetexte in Produktion nicht an).
type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const validId = (id: unknown) => Number.isInteger(id) && (id as number) > 0;

async function guard<T>(fn: () => Promise<T>): Promise<Result<T>> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Nicht gespeichert");
  }
}

export async function createVideoAction(input: { arbeitstitel?: string; phase?: VideoPatch["phase"]; geplant?: string | null }): Promise<Result<number>> {
  return guard(() =>
    createVideo({
      arbeitstitel: (input.arbeitstitel ?? "").trim() || "Neue Idee",
      phase: input.phase ?? "idee",
      ...(input.geplant ? { geplant: input.geplant } : {}),
    }),
  );
}

export async function updateVideoAction(id: number, patch: VideoPatch): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Video");
  return guard(async () => {
    await updateVideo(id, patch);
    return undefined;
  });
}

export async function deleteVideoAction(id: number): Promise<Result> {
  if (!validId(id)) return fail("Unbekanntes Video");
  return guard(async () => {
    await deleteVideo(id);
    return undefined;
  });
}

// Aufgabe direkt am Video anlegen (Inbox des Boards, verknüpft)
export async function addVideoTaskAction(videoId: number, title: string): Promise<Result<number>> {
  if (!validId(videoId)) return fail("Unbekanntes Video");
  const t = typeof title === "string" ? title.trim().slice(0, 300) : "";
  if (!t) return fail("Titel fehlt");
  return guard(async () => {
    const { rows } = await db().query(
      `INSERT INTO tasks (title, column_id, position, video_id, source)
       SELECT $1, c.id, COALESCE((SELECT max(position) FROM tasks WHERE column_id = c.id), 0) + 1, $2, 'youtube'
       FROM board_columns c WHERE c.role = 'inbox' RETURNING id`,
      [t, videoId],
    );
    if (!rows[0]) throw new Error("Keine Inbox-Spalte gefunden");
    return rows[0].id as number;
  });
}

export async function saveYoutubeGoalAction(g: YoutubeGoal): Promise<Result> {
  const ziel = Math.round(Number(g.ziel));
  if (!(ziel >= 1 && ziel <= 1000)) return fail("Ziel: Anzahl Videos, 1 bis 1000");
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  if (!DATE.test(g.ab) || !DATE.test(g.bis) || g.ab > g.bis) return fail("Zeitraum: Datum von und bis prüfen");
  const titel = String(g.titel ?? "").trim().slice(0, 80) || `${ziel} YouTube-Videos`;
  return guard(async () => {
    await saveYoutubeGoal({ titel, ziel, ab: g.ab, bis: g.bis });
    return undefined;
  });
}
