-- Journal und Wochenreflexion im Tresor (29.11.2026): Ende-zu-Ende im Browser verschlüsselt, mit demselben
-- Schlüssel wie die gesperrten Notizen (Passwort oder Touch ID, src/lib/notiz-schloss.ts).
-- Der ganze Inhalt steht als ein Geheimtext in cipher (j1.iv.geheimtext). Ist cipher gesetzt, bleiben die alten
-- Spalten leer: Energie, Bereiche, Note und Texte sieht weder der Server noch Claude. Lesbar bleiben Tag, Woche und
-- ob etwas abgeschlossen ist (für den Morgen-Push und die Wochen-Chips).
-- Alte Einträge (mit APP_SECRET verschlüsselt) zieht der Browser beim ersten Entsperren um.

ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS cipher text;
ALTER TABLE journal_thoughts ADD COLUMN IF NOT EXISTS cipher text;
ALTER TABLE weekly_reflections ADD COLUMN IF NOT EXISTS cipher text;

-- Claudes Wochenrückblick bekommt keine Check-in-Daten mehr. Auch die gespeicherten Daten früherer Rückblicke
-- (Energie und Bereiche pro Tag) fliegen raus.
UPDATE weekly_reviews SET facts = facts - 'journal' WHERE facts ? 'journal';
