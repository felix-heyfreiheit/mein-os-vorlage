-- Mehr Farbe: Bereiche, Projekte und Spalten bekommen eine Farbe aus der Palette (Schlüssel wie „gruen“, siehe src/lib/farben.ts).
ALTER TABLE areas ADD COLUMN IF NOT EXISTS color text;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS color text;
ALTER TABLE board_columns ADD COLUMN IF NOT EXISTS color text;

UPDATE areas SET color = CASE name
  WHEN 'Arbeit' THEN 'gruen'
  WHEN 'Content' THEN 'orange'
  WHEN 'Finanzen' THEN 'gelb'
  WHEN 'Privat' THEN 'pink'
END
WHERE color IS NULL;

UPDATE board_columns SET color = CASE role
  WHEN 'inbox' THEN 'grau'
  WHEN 'today' THEN 'blau'
  WHEN 'claude' THEN 'orange'
  WHEN 'review' THEN 'gelb'
  WHEN 'done' THEN 'gruen'
END
WHERE color IS NULL;
