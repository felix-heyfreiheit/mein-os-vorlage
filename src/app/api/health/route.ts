import { db } from "@/lib/db";

// Für den Server-Check: antwortet ok, wenn App und Datenbank laufen.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db().query("SELECT 1");
    return Response.json({ ok: true, db: true });
  } catch {
    return Response.json({ ok: false, db: false }, { status: 503 });
  }
}
