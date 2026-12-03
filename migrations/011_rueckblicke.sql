-- Wochenrückblick: Sonntagabend schreibt Claude aus Board, Fokus, Sessions und Kalender einen Rückblick.
-- facts = Zahlen und Listen der Woche (Stand beim Schreiben), text = was Claude daraus macht, answers = deine Antworten.
CREATE TABLE IF NOT EXISTS weekly_reviews (
  id           serial PRIMARY KEY,
  week_start   date NOT NULL UNIQUE,              -- Montag der Woche (deine Zeitzone)
  facts        jsonb NOT NULL DEFAULT '{}',
  text         jsonb,                             -- { saetze: [3], fragen: [3], naechste_woche: { fokus, punkte } }
  error        text NOT NULL DEFAULT '',          -- letzter Fehler beim Schreiben, sonst leer
  answers      jsonb NOT NULL DEFAULT '[]',       -- Antworten auf die drei Fragen, gleiche Reihenfolge
  answered_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
