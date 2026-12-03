import { hookTokenValid } from "@/lib/claude-sessions";
import { createFolder, createNote, folderIdByName, getNote, listNotes, noteMarkdown, updateNote } from "@/lib/notizen";

// Notizen für Claude-Sessions auf dem Mac (Werkzeug mein-os notizen / notiz / notiz-neu). Gleicher Token wie die Hooks.
//   GET ?q=suche        Liste der Treffer
//   GET ?id=12          eine Notiz komplett als Markdown
//   POST { title, body, tags?, ordner?, id? }   neue Notiz anlegen (body als Markdown), mit id die vorhandene überschreiben.
//   Gesperrte Notizen gibt es hier nicht (weder lesen noch überschreiben).
//   Ordner per Name, fehlt er, wird er angelegt. Der Editor kennt keine Tabellen: vorher in Listen umwandeln.

export async function GET(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  const url = new URL(request.url);
  const id = Number(url.searchParams.get("id"));
  if (id) {
    const n = await getNote(id, { ohneGesperrte: true });
    if (!n) return Response.json({ error: "Notiz nicht gefunden" }, { status: 404 });
    return Response.json({ id: n.id, title: n.title, tags: n.tags, markdown: noteMarkdown(n), url: `/notizen?n=${n.id}` });
  }
  const notes = await listNotes({ folder: "alle", q: url.searchParams.get("q") ?? "", tag: url.searchParams.get("tag") ?? undefined, limit: 30, ohneGesperrte: true });
  return Response.json({ notes: notes.map((n) => ({ id: n.id, title: n.title, tags: n.tags, preview: n.preview, updatedAt: n.updatedAt })) });
}

export async function POST(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  const input = (await request.json().catch(() => null)) as { title?: unknown; body?: unknown; tags?: unknown; ordner?: unknown } | null;
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  const body = typeof input?.body === "string" ? input.body : "";
  if (!title || !body.trim()) return Response.json({ error: "Titel und Text fehlen" }, { status: 400 });
  const tags = Array.isArray(input?.tags) ? input.tags.filter((t): t is string => typeof t === "string") : [];
  const ordner = typeof input?.ordner === "string" ? input.ordner.trim() : "";
  const folderId = ordner ? ((await folderIdByName(ordner)) ?? (await createFolder(ordner))) : null;
  // Mit id: vorhandene Notiz überschreiben (Titel, Text, Tags, Ordner), sonst neu anlegen
  const existing = Number((input as { id?: unknown } | null)?.id);
  if (existing) {
    if (!(await getNote(existing, { ohneGesperrte: true }))) return Response.json({ error: "Notiz nicht gefunden" }, { status: 404 });
    await updateNote(existing, { title, body, tags, ...(ordner ? { folderId } : {}) });
    return Response.json({ id: existing, url: `/notizen?n=${existing}` });
  }
  const id = await createNote({ title, body, tags, folderId });
  return Response.json({ id, url: `/notizen?n=${id}` });
}
