-- Journal (Karte 18): Morgen-Check-in statt Daily Stoic plus freie Gedanken.
-- Texte stehen verschlüsselt drin (AES-256-GCM mit APP_SECRET, src/lib/crypto.ts), damit andere Datenbank-Rollen
-- auf dem gemeinsamen Server sie nicht lesen können. Energie, Datum und Bereiche bleiben lesbar für Kurven und Muster.

-- Bereiche für „Worauf konzentrierst du dich heute?“ (Kacheln mit Symbol, eigene per Plus)
CREATE TABLE IF NOT EXISTS journal_areas (
  id           serial PRIMARY KEY,
  name         text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 40),
  icon         text NOT NULL DEFAULT 'stern',       -- Schlüssel aus src/components/journal/icons.tsx
  color        text,                                -- Paletten-Schlüssel wie bei Bereichen und Projekten
  position     double precision NOT NULL DEFAULT 0,
  hidden       boolean NOT NULL DEFAULT false,      -- ausgeblendet statt gelöscht, alte Einträge behalten ihren Namen
  os_area_ids  integer[] NOT NULL DEFAULT '{}',     -- OS-Bereiche, die an diesem Tag auf der Startseite nach oben rücken
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS journal_areas_name ON journal_areas (lower(name));

-- Ein Morgen-Check-in pro Tag (deine Zeitzone)
CREATE TABLE IF NOT EXISTS journal_entries (
  id            serial PRIMARY KEY,
  day           date NOT NULL UNIQUE,
  energy        smallint CHECK (energy BETWEEN 1 AND 10),
  gedanken      text NOT NULL DEFAULT '',            -- verschlüsselt
  fokus         integer[] NOT NULL DEFAULT '{}',     -- journal_areas.id
  dankbar       text NOT NULL DEFAULT '',            -- verschlüsselt
  freude        text NOT NULL DEFAULT '',            -- verschlüsselt
  verantwortung text NOT NULL DEFAULT '',            -- verschlüsselt
  privat        boolean NOT NULL DEFAULT false,      -- true: Claude liest diesen Eintrag nie
  done_at       timestamptz,                         -- alle Fragen durch
  suggestions   jsonb NOT NULL DEFAULT '[]',         -- Aufgabenvorschläge von Claude, als verschlüsselter JSON-Text
  analyzed_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Gedanken zwischendurch (auch private Aufgaben), unabhängig vom Check-in
CREATE TABLE IF NOT EXISTS journal_thoughts (
  id           serial PRIMARY KEY,
  body         text NOT NULL,                        -- verschlüsselt
  privat       boolean NOT NULL DEFAULT false,
  suggestions  jsonb NOT NULL DEFAULT '[]',
  analyzed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS journal_thoughts_created ON journal_thoughts (created_at DESC);

-- Startwerte: allgemeine Lebensbereiche für den Morgen-Check-in. In der App unter Journal, Einstellungen änderbar.
INSERT INTO journal_areas (name, icon, color, position, os_area_ids)
SELECT v.name, v.icon, v.color, v.position,
       coalesce((SELECT array_agg(a.id ORDER BY a.id) FROM areas a WHERE a.name = ANY (v.links)), '{}')
FROM (VALUES
  ('Arbeit', 'arbeit', 'blau', 1, ARRAY['Arbeit']),
  ('Entspannen', 'sofa', 'tuerkis', 2, ARRAY[]::text[]),
  ('Familie', 'familie', 'orange', 3, ARRAY['Privat']),
  ('Freunde', 'freunde', 'gelb', 4, ARRAY['Privat']),
  ('Dating', 'herz', 'pink', 5, ARRAY[]::text[]),
  ('Fitness', 'hantel', 'rot', 6, ARRAY[]::text[]),
  ('Haustiere', 'pfote', 'braun', 7, ARRAY[]::text[]),
  ('Sport', 'ball', 'gruen', 8, ARRAY[]::text[]),
  ('Selbstfürsorge', 'funkeln', 'violett', 9, ARRAY[]::text[]),
  ('Shopping', 'tasche', 'pink', 10, ARRAY[]::text[]),
  ('Gutes Essen', 'besteck', 'orange', 11, ARRAY[]::text[]),
  ('Putzen', 'putzen', 'tuerkis', 12, ARRAY['Privat']),
  ('Kreativität', 'palette', 'violett', 13, ARRAY['Content']),
  ('Spiritualität', 'lotus', 'indigo', 14, ARRAY[]::text[]),
  ('Zeit allein verbringen', 'person', 'grau', 15, ARRAY[]::text[]),
  ('Anderen helfen', 'hand', 'gelb', 16, ARRAY[]::text[]),
  ('Gesundheit', 'puls', 'rot', 17, ARRAY[]::text[]),
  ('Home to dos', 'haus', 'braun', 18, ARRAY['Privat']),
  ('Personal Growth', 'spross', 'gruen', 19, ARRAY[]::text[]),
  ('Marketing Growth', 'kurve', 'blau', 20, ARRAY['Arbeit', 'Content']),
  ('Achtsamkeit', 'wind', 'tuerkis', 21, ARRAY[]::text[]),
  ('Connection', 'link', 'indigo', 22, ARRAY[]::text[]),
  ('Entdecken', 'kompass', 'gruen', 23, ARRAY[]::text[]),
  ('Energy', 'blitz', 'gelb', 24, ARRAY[]::text[]),
  ('Orga', 'liste', 'grau', 25, ARRAY['Finanzen']),
  ('Erfolge', 'pokal', 'gelb', 26, ARRAY[]::text[])
) AS v(name, icon, color, position, links)
WHERE NOT EXISTS (SELECT 1 FROM journal_areas);
