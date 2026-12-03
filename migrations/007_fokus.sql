-- Fokus-Modus: Zeit an einer Aufgabe oder einem Projekt messen, ersetzt die Quest-App.
CREATE TABLE IF NOT EXISTS focus_sessions (
  id               serial PRIMARY KEY,
  title            text NOT NULL DEFAULT '',
  task_id          integer REFERENCES tasks(id) ON DELETE SET NULL,
  project_id       integer REFERENCES projects(id) ON DELETE SET NULL,
  area_id          integer REFERENCES areas(id) ON DELETE SET NULL,
  started_at       timestamptz NOT NULL DEFAULT now(),
  ended_at         timestamptz,
  planned_minutes  integer,                    -- Countdown, leer = offener Timer
  note             text NOT NULL DEFAULT '',   -- Wiedereinstieg: wo stehe ich, was ist der nächste Schritt
  manual           boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
-- Es läuft höchstens ein Fokus gleichzeitig
CREATE UNIQUE INDEX IF NOT EXISTS focus_one_running ON focus_sessions ((true)) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS focus_started ON focus_sessions (started_at);
