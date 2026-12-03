import { hookTokenValid } from "@/lib/claude-sessions";
import { db } from "@/lib/db";

// Notizen fürs Vault abholen (GET) und als abgelegt melden (POST {ids}).
// Aufruf vom Mac (Hook nach jeder Claude-Antwort und Werkzeug mein-os inbox), gleicher Token wie die Hooks.

export async function GET(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  const { rows } = await db().query(
    "SELECT id, title, content, source, created_at FROM vault_notes WHERE synced_at IS NULL ORDER BY id LIMIT 50",
  );
  return Response.json({ notes: rows });
}

export async function POST(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  const b = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(b?.ids) ? b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100) : [];
  if (ids.length) await db().query("UPDATE vault_notes SET synced_at = now() WHERE id = ANY($1::int[])", [ids]);
  return Response.json({ ok: true, count: ids.length });
}
