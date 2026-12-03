import { db } from "@/lib/db";
import { hookTokenValid } from "@/lib/claude-sessions";
import { findVideo } from "@/lib/youtube";

// Für Claude-Sessions: „Leg mir eine Aufgabe an“ und offene Aufgaben lesen.
// Aufruf über das Kommandozeilen-Werkzeug mein-os auf dem Mac (gleicher Token wie die Hooks).

export async function GET(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  const { rows } = await db().query(
    `SELECT t.id, t.title, c.name AS status, to_char(t.due_date, 'YYYY-MM-DD') AS faellig, t.priority AS prioritaet,
            p.title AS projekt, a.name AS bereich
     FROM tasks t JOIN board_columns c ON c.id = t.column_id
     LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN areas a ON a.id = t.area_id
     WHERE c.role IS DISTINCT FROM 'done'
     ORDER BY c.position, t.priority DESC, t.position LIMIT 200`,
  );
  return Response.json({ tasks: rows });
}

export async function POST(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const title = typeof b?.title === "string" ? b.title.trim().slice(0, 300) : "";
  if (!title) return Response.json({ error: "Titel fehlt" }, { status: 400 });
  const notes = typeof b?.notes === "string" ? b.notes.slice(0, 20000) : "";
  const due = typeof b?.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : null;
  const priority = Math.max(0, Math.min(3, Number(b?.priority) || 0));
  const project = typeof b?.project === "string" ? b.project.trim() : "";
  const area = typeof b?.area === "string" ? b.area.trim() : "";
  // YouTube-Studio: Aufgabe gleich mit einem Video verknüpfen (Nummer, YouTube-ID oder id:<n>)
  const videoId = typeof b?.video === "string" || typeof b?.video === "number" ? await findVideo(String(b.video)) : null;
  if (b?.video && !videoId) return Response.json({ error: "Video nicht gefunden" }, { status: 404 });
  const { rows } = await db().query(
    `INSERT INTO tasks (title, notes, column_id, position, due_date, priority, source, project_id, area_id, video_id)
     SELECT $1, $2, c.id, COALESCE((SELECT max(position) FROM tasks WHERE column_id = c.id), 0) + 1, $3::date, $4, 'session',
            (SELECT id FROM projects WHERE $5 <> '' AND lower(title) = lower($5) LIMIT 1),
            (SELECT id FROM areas WHERE $6 <> '' AND lower(name) = lower($6) LIMIT 1), $7
     FROM board_columns c WHERE c.role = 'inbox'
     RETURNING id`,
    [title, notes, due, priority, project, area, videoId],
  );
  if (!rows[0]) return Response.json({ error: "Keine Inbox-Spalte gefunden" }, { status: 500 });
  return Response.json({ ok: true, id: rows[0].id, url: `/tasks?task=${rows[0].id}` });
}
