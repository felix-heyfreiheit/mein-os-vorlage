-- Nachtschicht: eigene Spalte im Board, Läufe und Ergebnisse je Karte.
-- du ziehst Karten in „Nachtschicht“, der Mac arbeitet sie nachts mit Claude ab (hooks/mein-os-nachtschicht.mjs).
ALTER TABLE board_columns DROP CONSTRAINT IF EXISTS board_columns_role_check;
ALTER TABLE board_columns ADD CONSTRAINT board_columns_role_check
  CHECK (role IN ('inbox', 'today', 'night', 'claude', 'review', 'done'));

INSERT INTO board_columns (name, role, position, color)
SELECT 'Nachtschicht', 'night', coalesce((SELECT position FROM board_columns WHERE role = 'today'), 2) + 0.5, 'indigo'
WHERE NOT EXISTS (SELECT 1 FROM board_columns WHERE role = 'night');

CREATE TABLE IF NOT EXISTS night_runs (
  id            serial PRIMARY KEY,
  started_at    timestamptz NOT NULL DEFAULT now(),
  ended_at      timestamptz,
  trigger       text NOT NULL DEFAULT 'zeit',  -- zeit oder hand („Jetzt starten“)
  total         integer NOT NULL DEFAULT 0,
  fertig        integer NOT NULL DEFAULT 0,
  braucht_dich  integer NOT NULL DEFAULT 0,
  fehler        integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS night_runs_started ON night_runs (started_at);

CREATE TABLE IF NOT EXISTS night_items (
  id          serial PRIMARY KEY,
  run_id      integer NOT NULL REFERENCES night_runs(id) ON DELETE CASCADE,
  task_id     integer REFERENCES tasks(id) ON DELETE SET NULL,
  title       text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'laeuft' CHECK (status IN ('laeuft', 'fertig', 'braucht_dich', 'fehler')),
  summary     text NOT NULL DEFAULT '',
  details     jsonb NOT NULL DEFAULT '{}',
  started_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  UNIQUE (run_id, task_id)
);
