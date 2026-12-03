-- Notizen wie in Notion: Ordner, Notizen mit Tags, Meeting-Notizen aus Fathom.
-- Nummer 012, weil Branch nachtschicht/17 schon 011 belegt (Rückblicke).

CREATE TABLE IF NOT EXISTS note_folders (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  color       text,
  position    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- body ist Markdown, eine Zeile je Block (Überschrift, Liste, Checkbox, Absatz).
-- Meeting-Notizen: transcript und summary aus Fathom, suggestions sind Aufgabenvorschläge von Claude
-- ([{ titel, notiz, task_id | null, verworfen }]), aufs Board kommen sie erst nach Dein Klick.
CREATE TABLE IF NOT EXISTS notes (
  id           serial PRIMARY KEY,
  folder_id    integer REFERENCES note_folders(id) ON DELETE SET NULL,
  title        text NOT NULL DEFAULT '',
  body         text NOT NULL DEFAULT '',
  tags         text[] NOT NULL DEFAULT '{}',
  pinned       boolean NOT NULL DEFAULT false,
  kind         text NOT NULL DEFAULT 'notiz' CHECK (kind IN ('notiz', 'meeting')),
  source       text NOT NULL DEFAULT 'os',
  external_id  text UNIQUE,
  meeting      jsonb,
  transcript   text,
  summary      text,
  suggestions  jsonb NOT NULL DEFAULT '[]',
  analyzed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notes_folder ON notes (folder_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS notes_updated ON notes (updated_at DESC);
CREATE INDEX IF NOT EXISTS notes_tags ON notes USING gin (tags);

-- Startordner. Fathom legt Meeting-Notizen in „Meetings“.
INSERT INTO note_folders (name, color, position)
SELECT v.name, v.color, v.position
FROM (VALUES ('Meetings', 'meer', 1), ('Ideen', 'gelb', 2)) AS v(name, color, position)
WHERE NOT EXISTS (SELECT 1 FROM note_folders);
