-- Ziele als OKR-System (20.11.2026): Bereich → Objective → Key Results.
-- Die Tabelle goals bleibt und hält jetzt die Key Results. Neu darüber: objectives.
-- Neue KR-Art „zaehler“ (0 bis Zielwert, hochzählen oder Stand setzen), neue Quelle „habit“ (zählt Haken eines Habits).
-- Wöchentlicher Check-in je Objective (Ampel und Notiz), gemacht in der Wochenreflexion am Sonntag.

CREATE TABLE IF NOT EXISTS objectives (
  id           serial PRIMARY KEY,
  title        text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  area_id      integer REFERENCES areas(id) ON DELETE SET NULL,
  notes        text NOT NULL DEFAULT '',        -- Warum ist mir das wichtig
  start_date   date,
  due_date     date,
  done_at      timestamptz,
  archived_at  timestamptz,                     -- aus dem Blick, aber nicht gelöscht
  position     double precision NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS objectives_area ON objectives (area_id);

ALTER TABLE goals ADD COLUMN IF NOT EXISTS objective_id integer REFERENCES objectives(id) ON DELETE CASCADE;
ALTER TABLE goals ADD COLUMN IF NOT EXISTS habit_id integer REFERENCES habits(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS goals_objective ON goals (objective_id);

-- Art und Quelle erweitern (die alten Prüfungen haben automatische Namen, deshalb über den Katalog löschen)
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'goals'::regclass AND contype = 'c'
      AND (pg_get_constraintdef(oid) LIKE '%kind%' OR pg_get_constraintdef(oid) LIKE '%source%')
  LOOP
    EXECUTE format('ALTER TABLE goals DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE goals ADD CONSTRAINT goals_kind_check CHECK (kind IN ('zahl', 'zaehler', 'woche', 'janein', 'meilensteine'));
ALTER TABLE goals ADD CONSTRAINT goals_source_check CHECK (source IN ('manuell', 'pipeline', 'youtube', 'habit'));

CREATE TABLE IF NOT EXISTS objective_checkins (
  id            serial PRIMARY KEY,
  objective_id  integer NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  week_start    date NOT NULL,
  confidence    text CHECK (confidence IS NULL OR confidence IN ('gut', 'wackelig', 'kritisch')),
  note          text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (objective_id, week_start)
);

-- Ältere Ziele ohne Objective (aus der Zeit vor den OKRs) kommen in ein archiviertes Objective, nichts wird gelöscht.
-- Bei einer frischen Einrichtung gibt es keine, dann passiert hier nichts.
INSERT INTO objectives (title, notes, archived_at, position)
SELECT 'Alte Ziele (vor dem OKR-Umbau)', 'Automatisch archiviert beim Umstieg auf OKRs. Bei Bedarf einzelne KRs in ein neues Objective übernehmen oder löschen.', now(), 0
WHERE EXISTS (SELECT 1 FROM goals WHERE objective_id IS NULL);
UPDATE goals SET objective_id = (SELECT id FROM objectives WHERE title = 'Alte Ziele (vor dem OKR-Umbau)' ORDER BY id LIMIT 1), draft = false
WHERE objective_id IS NULL;

-- Echtzeit wie bei Habits und Aufgaben
DROP TRIGGER IF EXISTS os_live_objectives ON objectives;
CREATE TRIGGER os_live_objectives AFTER INSERT OR UPDATE OR DELETE ON objectives FOR EACH STATEMENT EXECUTE FUNCTION os_notify_change();
