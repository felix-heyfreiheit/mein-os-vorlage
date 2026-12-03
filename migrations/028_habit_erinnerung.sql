-- Push-Erinnerung pro Habit (Karte 144, 18.11.2026): Uhrzeiten und Wochentage.
-- NULL = keine Erinnerung. Sonst {"times": ["08:00", …], "days": [1..7], "skipDone": true}, Tage nach ISO (1 = Montag).
ALTER TABLE habits ADD COLUMN IF NOT EXISTS reminder jsonb;
