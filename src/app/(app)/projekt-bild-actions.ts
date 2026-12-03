"use server";

import { revalidatePath } from "next/cache";
import { hasSession } from "@/lib/auth";
import { db } from "@/lib/db";

// Titelbild pro Projekt (20.11.2026). Der Browser verkleinert vorher auf höchstens 1600 px (JPEG).
const MAX_BYTES = 900_000;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

type Res = { ok: true } | { ok: false; error: string };

export async function setProjectCover(projectId: number, form: FormData): Promise<Res> {
  if (!(await hasSession())) return { ok: false, error: "Nicht angemeldet" };
  if (!Number.isInteger(projectId) || projectId <= 0) return { ok: false, error: "Ungültiges Projekt" };
  const file = form.get("bild");
  if (!(file instanceof File)) return { ok: false, error: "Kein Bild gewählt" };
  if (!TYPES.includes(file.type)) return { ok: false, error: "Nur JPG, PNG oder WebP" };
  if (file.size > MAX_BYTES) return { ok: false, error: "Bild zu groß" };
  const data = Buffer.from(await file.arrayBuffer());
  await db().query(
    `INSERT INTO project_covers (project_id, mime, data) VALUES ($1, $2, $3)
     ON CONFLICT (project_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()`,
    [projectId, file.type, data],
  );
  revalidatePath("/");
  revalidatePath("/projekte");
  return { ok: true };
}

export async function removeProjectCover(projectId: number): Promise<Res> {
  if (!(await hasSession())) return { ok: false, error: "Nicht angemeldet" };
  await db().query("DELETE FROM project_covers WHERE project_id = $1", [projectId]);
  revalidatePath("/");
  revalidatePath("/projekte");
  return { ok: true };
}
