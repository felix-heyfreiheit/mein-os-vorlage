-- Icon pro Habit (17.11.2026). In der Datenbank steht nur der Schlüssel aus src/components/habits/icons.tsx.
ALTER TABLE habits ADD COLUMN IF NOT EXISTS icon text CHECK (icon IS NULL OR length(icon) <= 30);

