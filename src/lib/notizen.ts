import "server-only";
import { db } from "./db";
import { cleanTags, preview } from "./notiz-blocks";

// Notizen im OS: Ordner links, Liste in der Mitte, Editor rechts. Inhalt als Markdown in notes.body.

export type NoteFolder = { id: number; name: string; color: string | null; count: number };

export type Suggestion = { titel: string; notiz: string; taskId: number | null; verworfen: boolean };

export type MeetingInfo = {
  url?: string;
  shareUrl?: string;
  start?: string | null;
  end?: string | null;
  invitees?: { name: string; extern: boolean }[];
  fathomSummary?: string | null;
};

export type NoteListItem = {
  id: number;
  title: string;
  preview: string;
  tags: string[];
  folderId: number | null;
  kind: "notiz" | "meeting";
  pinned: boolean;
  updatedAt: string;
  meetingStart: string | null;
  // Gesperrt: Inhalt nur verschlüsselt in cipher, entschlüsselt wird im Browser (src/lib/notiz-schloss.ts)
  locked: boolean;
};

export type Note = NoteListItem & {
  body: string;
  source: string;
  meeting: MeetingInfo | null;
  transcript: string | null;
  summary: string | null;
  suggestions: Suggestion[];
  analyzedAt: string | null;
  createdAt: string;
  cipher: string | null;
};

// Auswahl links: ein Ordner (Zahl), alle, ohne Ordner oder nur Meetings
export type FolderFilter = number | "alle" | "ohne" | "meetings";

export function parseFolderFilter(v: unknown): FolderFilter {
  if (v === "ohne" || v === "meetings") return v;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : "alle";
}

type Row = {
  id: number;
  title: string;
  body: string;
  tags: string[];
  folder_id: number | null;
  kind: "notiz" | "meeting";
  pinned: boolean;
  updated_at: Date;
  created_at: Date;
  source: string;
  meeting: MeetingInfo | null;
  transcript: string | null;
  summary: string | null;
  suggestions: Suggestion[];
  analyzed_at: Date | null;
  locked: boolean;
  cipher: string | null;
};

function toItem(r: Row): NoteListItem {
  return {
    id: r.id,
    title: r.title,
    preview: r.locked ? "" : preview(r.body || r.summary || ""),
    tags: r.tags,
    folderId: r.folder_id,
    kind: r.kind,
    pinned: r.pinned,
    updatedAt: r.updated_at.toISOString(),
    meetingStart: r.meeting?.start ?? null,
    locked: !!r.locked,
  };
}

function toNote(r: Row): Note {
  return {
    ...toItem(r),
    body: r.body,
    source: r.source,
    meeting: r.meeting,
    transcript: r.transcript,
    summary: r.summary,
    suggestions: Array.isArray(r.suggestions) ? r.suggestions : [],
    analyzedAt: r.analyzed_at ? r.analyzed_at.toISOString() : null,
    createdAt: r.created_at.toISOString(),
    cipher: r.locked ? r.cipher : null,
  };
}

export async function listFolders(): Promise<{ folders: NoteFolder[]; total: number; unfiled: number; meetings: number }> {
  const [f, c] = await Promise.all([
    db().query(
      `SELECT f.id, f.name, f.color, count(n.id)::int AS count
       FROM note_folders f LEFT JOIN notes n ON n.folder_id = f.id
       GROUP BY f.id ORDER BY f.position, f.id`,
    ),
    db().query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE folder_id IS NULL)::int AS unfiled,
              count(*) FILTER (WHERE kind = 'meeting')::int AS meetings FROM notes`,
    ),
  ]);
  return { folders: f.rows, ...c.rows[0] };
}

export async function listTags(): Promise<{ tag: string; count: number }[]> {
  const { rows } = await db().query(
    `SELECT t AS tag, count(*)::int AS count FROM notes, unnest(tags) AS t GROUP BY t ORDER BY count(*) DESC, t LIMIT 60`,
  );
  return rows;
}

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// Suche über Titel, Text, Tags, Zusammenfassung und Transkript. Jedes Wort muss irgendwo vorkommen.
// ohneGesperrte: für alles, was Claude liest (Connector, mein-os notizen). Dort tauchen gesperrte Notizen gar nicht auf, auch nicht der Titel.
export async function listNotes(opts: { folder: FolderFilter; tag?: string; q?: string; limit?: number; ohneGesperrte?: boolean }): Promise<NoteListItem[]> {
  const where: string[] = [];
  const values: unknown[] = [];
  const add = (v: unknown) => {
    values.push(v);
    return `$${values.length}`;
  };
  if (typeof opts.folder === "number") where.push(`folder_id = ${add(opts.folder)}`);
  else if (opts.folder === "ohne") where.push("folder_id IS NULL");
  else if (opts.folder === "meetings") where.push("kind = 'meeting'");
  if (opts.tag) where.push(`${add(opts.tag)} = ANY(tags)`);
  if (opts.ohneGesperrte) where.push("NOT locked");
  const words = (opts.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 8);
  for (const w of words) {
    const p = add(like(w));
    where.push(
      `(title ILIKE ${p} OR body ILIKE ${p} OR coalesce(summary, '') ILIKE ${p} OR coalesce(transcript, '') ILIKE ${p} OR array_to_string(tags, ' ') ILIKE ${p})`,
    );
  }
  const { rows } = await db().query<Row>(
    `SELECT id, title, left(body, 800) AS body, left(summary, 800) AS summary, tags, folder_id, kind, pinned, updated_at, meeting, locked
     FROM notes ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY pinned DESC, updated_at DESC LIMIT ${add(opts.limit ?? 300)}`,
    values,
  );
  return rows.map(toItem);
}

export async function getNote(id: number, opts: { ohneGesperrte?: boolean } = {}): Promise<Note | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const { rows } = await db().query<Row>("SELECT * FROM notes WHERE id = $1", [id]);
  if (!rows[0] || (opts.ohneGesperrte && rows[0].locked)) return null;
  return toNote(rows[0]);
}

export async function createNote(input: { folderId?: number | null; tags?: string[]; title?: string; body?: string }): Promise<number> {
  const { rows } = await db().query(
    `INSERT INTO notes (folder_id, title, body, tags)
     VALUES ((SELECT id FROM note_folders WHERE id = $1), $2, $3, $4) RETURNING id`,
    [input.folderId ?? null, (input.title ?? "").slice(0, 300), (input.body ?? "").slice(0, 200000), cleanTags(input.tags ?? [])],
  );
  return rows[0].id;
}

// cipher: neuer verschlüsselter Inhalt einer gesperrten Notiz. body wird bei gesperrten Notizen nie geschrieben
// (auch nicht von einer alten Offline-Änderung oder mein-os notiz-neu), cipher nur bei gesperrten.
export type NotePatch = { title?: string; body?: string; cipher?: string; tags?: string[]; folderId?: number | null; pinned?: boolean };

export async function updateNote(id: number, patch: NotePatch): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    values.push(v);
    sets.push(sql.replace("?", `$${values.length}`));
  };
  if (typeof patch.title === "string") add("title = ?", patch.title.slice(0, 300));
  if (typeof patch.body === "string") add("body = CASE WHEN locked THEN '' ELSE ? END", patch.body.slice(0, 200000));
  if (typeof patch.cipher === "string") add("cipher = CASE WHEN locked THEN ? ELSE cipher END", patch.cipher.slice(0, 600000));
  if (patch.tags) add("tags = ?", cleanTags(patch.tags));
  if ("folderId" in patch) add("folder_id = (SELECT id FROM note_folders WHERE id = ?)", patch.folderId ?? null);
  if (typeof patch.pinned === "boolean") add("pinned = ?", patch.pinned);
  if (!sets.length) return;
  values.push(id);
  await db().query(`UPDATE notes SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length}`, values);
}

// Sperren: der Browser schickt den verschlüsselten Inhalt, alles Lesbare fliegt raus (auch Claudes Auswertung).
// Fathom-Notizen nicht, dort schreibt Fathom selbst hinein.
export async function lockNote(id: number, cipher: string): Promise<boolean> {
  const { rowCount } = await db().query(
    `UPDATE notes SET locked = true, cipher = $1, body = '', summary = NULL, transcript = NULL, suggestions = '[]', analyzed_at = NULL,
            updated_at = now()
     WHERE id = $2 AND source <> 'fathom'`,
    [cipher.slice(0, 600000), id],
  );
  return (rowCount ?? 0) > 0;
}

// Schloss entfernen: der Browser schickt den entschlüsselten Text zurück
export async function unlockNote(id: number, body: string, summary: string | null): Promise<void> {
  await db().query("UPDATE notes SET locked = false, cipher = NULL, body = $1, summary = $2, updated_at = now() WHERE id = $3", [
    body.slice(0, 200000),
    summary ? summary.slice(0, 50000) : null,
    id,
  ]);
}

export async function lockedCount(): Promise<number> {
  const { rows } = await db().query("SELECT count(*)::int AS n FROM notes WHERE locked");
  return rows[0].n;
}

export async function deleteNote(id: number): Promise<void> {
  await db().query("DELETE FROM notes WHERE id = $1", [id]);
}

export async function createFolder(name: string): Promise<number> {
  const { rows } = await db().query(
    `INSERT INTO note_folders (name, position) VALUES ($1, COALESCE((SELECT max(position) FROM note_folders), 0) + 1) RETURNING id`,
    [name.trim().slice(0, 80)],
  );
  return rows[0].id;
}

export async function updateFolder(id: number, patch: { name?: string; color?: string | null }): Promise<void> {
  if (typeof patch.name === "string" && patch.name.trim()) {
    await db().query("UPDATE note_folders SET name = $1 WHERE id = $2", [patch.name.trim().slice(0, 80), id]);
  }
  if ("color" in patch) await db().query("UPDATE note_folders SET color = $1 WHERE id = $2", [patch.color ?? null, id]);
}

// Notizen im Ordner bleiben erhalten und landen unter „Ohne Ordner“
export async function deleteFolder(id: number): Promise<void> {
  await db().query("DELETE FROM note_folders WHERE id = $1", [id]);
}

export async function folderIdByName(name: string): Promise<number | null> {
  const { rows } = await db().query("SELECT id FROM note_folders WHERE lower(name) = lower($1) ORDER BY id LIMIT 1", [name]);
  return rows[0]?.id ?? null;
}

export async function setSuggestions(id: number, suggestions: Suggestion[]): Promise<void> {
  await db().query("UPDATE notes SET suggestions = $1 WHERE id = $2", [JSON.stringify(suggestions), id]);
}

// Ganze Notiz als Markdown, für das Vault und für Claude-Sessions
export function noteMarkdown(n: Note): string {
  const parts: string[] = [];
  if (n.tags.length) parts.push(`Tags: ${n.tags.join(", ")}`);
  if (n.meeting?.start) parts.push(`Meeting: ${n.meeting.start}${n.meeting.shareUrl ? ` · Aufnahme: ${n.meeting.shareUrl}` : ""}`);
  if (n.body.trim()) parts.push(n.body.trim());
  if (n.summary?.trim()) parts.push(`## Zusammenfassung\n\n${n.summary.trim()}`);
  const open = n.suggestions.filter((s) => !s.verworfen);
  if (open.length) parts.push(`## Aufgaben\n\n${open.map((s) => `- [${s.taskId ? "x" : " "}] ${s.titel}`).join("\n")}`);
  if (n.transcript?.trim()) parts.push(`## Transkript\n\n${n.transcript.trim()}`);
  return parts.join("\n\n");
}
