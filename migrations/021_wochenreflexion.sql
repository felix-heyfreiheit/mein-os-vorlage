-- Wochenreflexion: deine eigenen Antworten zum Wochenrückblick (Note der Woche, Highlights, Herausforderungen,
-- Gelerntes, was er anders macht, Antwort auf Claudes Frage, drei Prioritäten für die nächste Woche).
-- Eigene Tabelle statt weekly_reviews, damit du auch ohne Claudes Text reflektieren kann.
-- Texte verschlüsselt wie im Journal (seal mit APP_SECRET), lesbar bleiben nur Woche, Note und Status.
CREATE TABLE IF NOT EXISTS weekly_reflections (
  id          serial PRIMARY KEY,
  week_start  date NOT NULL UNIQUE,                         -- Montag der Woche (deine Zeitzone)
  rating      smallint CHECK (rating BETWEEN 1 AND 10),     -- Wie war die Woche insgesamt?
  answers     text NOT NULL DEFAULT '',                     -- verschlüsselter JSON-Text, Felder in src/lib/reflexion-shared.ts
  privat      boolean NOT NULL DEFAULT false,               -- true: Claude liest die Reflexion nie, auch nicht in der Folgewoche
  done_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
