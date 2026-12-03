-- Ziele (Karte 26): Ziele nach Bereichen mit Ziel-Tracker.
-- Arten: zahl (Stand zum Zielwert, auch abwärts wie Gewicht), woche (Zielwert pro Woche, zum Beispiel Trainings),
-- janein (einfach erreicht oder nicht), meilensteine (Schritte zum Abhaken).
-- Quelle: manuell, oder der Stand kommt automatisch aus der Pipeline (50k) oder dem YouTube-Ziel.
CREATE TABLE IF NOT EXISTS goals (
  id             serial PRIMARY KEY,
  title          text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 120),
  area_id        integer REFERENCES areas(id) ON DELETE SET NULL,
  kind           text NOT NULL DEFAULT 'zahl' CHECK (kind IN ('zahl', 'woche', 'janein', 'meilensteine')),
  source         text NOT NULL DEFAULT 'manuell' CHECK (source IN ('manuell', 'pipeline', 'youtube')),
  unit           text NOT NULL DEFAULT '',
  start_value    numeric(14, 2),   -- Ausgangswert, leer = erster Eintrag gilt als Start
  current_value  numeric(14, 2),   -- letzter Stand (nur Art zahl)
  target_value   numeric(14, 2),   -- Zielwert, bei woche: pro Woche
  start_date     date,
  due_date       date,
  milestones     jsonb NOT NULL DEFAULT '[]',   -- [{ id, text, done }]
  notes          text NOT NULL DEFAULT '',
  draft          boolean NOT NULL DEFAULT false, -- von Claude vorgeschlagen, du hast noch nicht drübergeschaut
  done_at        timestamptz,
  position       double precision NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS goals_area ON goals (area_id);

-- Verlauf: jeder Eintrag ein neuer Stand (zahl) oder ein Schritt (woche, +1)
CREATE TABLE IF NOT EXISTS goal_entries (
  id          serial PRIMARY KEY,
  goal_id     integer NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  day         date NOT NULL,
  value       numeric(14, 2),   -- Stand nach dem Eintrag (zahl)
  delta       numeric(14, 2),   -- Veränderung (woche)
  note        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS goal_entries_goal ON goal_entries (goal_id, day);

-- Keine Startziele: Ziele legst du selbst in der App an.
