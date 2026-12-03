-- Habit Tracker (16.11.2026): tägliche Gewohnheiten zum Abhaken, nach dem Vorbild seiner bisherigen App.
-- Ein Haken pro Tag und Habit. Die Serie rechnet die App aus den Haken (habits-shared.ts), sie wird nicht gespeichert.
CREATE TABLE IF NOT EXISTS habits (
  id          serial PRIMARY KEY,
  title       text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 80),
  amount      integer CHECK (amount IS NULL OR amount BETWEEN 1 AND 100000),
  unit        text NOT NULL DEFAULT '' CHECK (length(unit) <= 30),
  color       text,
  position    double precision NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS habit_checks (
  habit_id    integer NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  day         date NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (habit_id, day)
);

-- Echtzeit wie bei den Aufgaben (Migration 025): Haken vom Handy erscheinen sofort am Mac
DROP TRIGGER IF EXISTS os_live_habits ON habits;
CREATE TRIGGER os_live_habits AFTER INSERT OR UPDATE OR DELETE ON habits FOR EACH STATEMENT EXECUTE FUNCTION os_notify_change();
DROP TRIGGER IF EXISTS os_live_habit_checks ON habit_checks;
CREATE TRIGGER os_live_habit_checks AFTER INSERT OR UPDATE OR DELETE ON habit_checks FOR EACH STATEMENT EXECUTE FUNCTION os_notify_change();

-- Keine Start-Habits: Habits legst du selbst in der App an.
