-- YouTube-Studio (Karte 24): Videos als eigener Typ, keine Aufgaben. Aufgaben lassen sich mit einem Video verknüpfen.
-- Das Skript lebt im Video (löst Notion ab). Zahlen kommen aus dem YouTube-Sammler auf dem Server (youtube.db),
-- zusammengefasst in stats.
CREATE TABLE IF NOT EXISTS videos (
  id               serial PRIMARY KEY,
  nummer           integer,                          -- Reihenfolge der Veröffentlichung, Ideen oft ohne
  arbeitstitel     text NOT NULL DEFAULT '',
  titel            text NOT NULL DEFAULT '',         -- Live-Titel auf YouTube
  phase            text NOT NULL DEFAULT 'idee'
                   CHECK (phase IN ('idee', 'konzept', 'skript', 'dreh', 'schnitt', 'verpackung', 'upload', 'live', 'nachbereitung')),
  position         double precision NOT NULL DEFAULT 0,
  geplant          date,
  veroeffentlicht  date,
  youtube_id       text NOT NULL DEFAULT '',
  laenge           text NOT NULL DEFAULT '',          -- „13:56“
  thema            text NOT NULL DEFAULT '',
  notizen          text NOT NULL DEFAULT '',
  skript           text NOT NULL DEFAULT '',          -- Markdown
  skript_at        timestamptz,
  vault_pfad       text NOT NULL DEFAULT '',          -- 03 Bereiche/YouTube/Video-NN-…
  stats            jsonb,                             -- Zusammenfassung aus youtube.db
  stats_at         timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS videos_youtube_id ON videos (youtube_id) WHERE youtube_id <> '';
CREATE INDEX IF NOT EXISTS videos_phase ON videos (phase, position);

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS video_id integer REFERENCES videos(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS tasks_video ON tasks (video_id);
