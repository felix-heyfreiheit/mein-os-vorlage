-- Etappe 2: Bereiche, Board-Spalten, Projekte, Tasks.

-- Bereiche: feste Liste, die du selten änderst (Fragebogen q09)
CREATE TABLE IF NOT EXISTS areas (
  id          serial PRIMARY KEY,
  name        text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 60),
  position    double precision NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Spalten des Boards: Du benennst und sortiert frei (q07).
-- Die Rolle sagt der Automatik, wohin eine Karte gehört.
CREATE TABLE IF NOT EXISTS board_columns (
  id          serial PRIMARY KEY,
  name        text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 40),
  role        text CHECK (role IN ('inbox', 'today', 'claude', 'review', 'done')),
  position    double precision NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- Jede Rolle höchstens einmal
CREATE UNIQUE INDEX IF NOT EXISTS board_columns_role ON board_columns (role) WHERE role IS NOT NULL;

CREATE TABLE IF NOT EXISTS projects (
  id           serial PRIMARY KEY,
  title        text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  description  text NOT NULL DEFAULT '',
  area_id      integer REFERENCES areas(id) ON DELETE SET NULL,
  status       text NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv', 'pausiert', 'abgeschlossen')),
  start_date   date,
  end_date     date,
  position     double precision NOT NULL DEFAULT 0,
  source       text NOT NULL DEFAULT 'os' CHECK (source IN ('os', 'vault')),
  vault_path   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS tasks (
  id            serial PRIMARY KEY,
  title         text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 300),
  notes         text NOT NULL DEFAULT '',
  column_id     integer NOT NULL REFERENCES board_columns(id),
  position      double precision NOT NULL DEFAULT 0,
  area_id       integer REFERENCES areas(id) ON DELETE SET NULL,
  project_id    integer REFERENCES projects(id) ON DELETE SET NULL,
  goal_id       integer,                          -- Ziele kommen in einer späteren Etappe
  due_date      date,
  priority      smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
  owner         text NOT NULL DEFAULT 'ich' CHECK (owner IN ('ich', 'claude', 'partner')),
  checklist     jsonb NOT NULL DEFAULT '[]'::jsonb,
  session_url   text NOT NULL DEFAULT '',
  source        text NOT NULL DEFAULT 'manuell',
  completed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_column ON tasks (column_id, position);
CREATE INDEX IF NOT EXISTS tasks_project ON tasks (project_id);
CREATE INDEX IF NOT EXISTS tasks_due ON tasks (due_date);

-- Startwerte (nur wenn noch leer)
INSERT INTO board_columns (name, role, position)
SELECT * FROM (VALUES
  ('Inbox', 'inbox', 1), ('Heute', 'today', 2), ('Bei Claude', 'claude', 3),
  ('Freigabe nötig', 'review', 4), ('Erledigt', 'done', 5)
) AS v(name, role, position)
WHERE NOT EXISTS (SELECT 1 FROM board_columns);

INSERT INTO areas (name, position)
SELECT * FROM (VALUES
  ('Arbeit', 1), ('Content', 2), ('Finanzen', 3), ('Privat', 4)
) AS v(name, position)
WHERE NOT EXISTS (SELECT 1 FROM areas);
