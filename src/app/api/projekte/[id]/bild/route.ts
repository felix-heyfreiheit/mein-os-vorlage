import { hasSession } from "@/lib/auth";
import { db } from "@/lib/db";

// Titelbild eines Projekts (Migration 030). Die Adresse trägt ?v=<Stand>, deshalb darf der Browser es lange behalten.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await hasSession())) return new Response("Nicht angemeldet", { status: 401 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response("Ungültig", { status: 400 });
  const { rows } = await db().query<{ mime: string; data: Buffer }>("SELECT mime, data FROM project_covers WHERE project_id = $1", [id]);
  if (!rows[0]) return new Response("Kein Bild", { status: 404 });
  return new Response(new Uint8Array(rows[0].data), {
    headers: { "Content-Type": rows[0].mime, "Cache-Control": "private, max-age=31536000, immutable" },
  });
}
