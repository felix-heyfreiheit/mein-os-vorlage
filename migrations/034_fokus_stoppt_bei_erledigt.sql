-- Wird eine Aufgabe erledigt, endet ihr laufender Fokus-Timer (01.12.2026: Aufgabe abgehakt,
-- Timer lief weiter). Als Trigger, damit es für jeden Weg gilt: Board, Planen, Tabelle, Entscheidungen,
-- Connector, Mail, Offline-Abgleich.
CREATE OR REPLACE FUNCTION focus_stop_on_done() RETURNS trigger AS $$
BEGIN
  UPDATE focus_sessions SET ended_at = now() WHERE ended_at IS NULL AND task_id = NEW.id;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tasks_focus_stop_on_done ON tasks;
CREATE TRIGGER tasks_focus_stop_on_done
  AFTER UPDATE OF completed_at ON tasks
  FOR EACH ROW
  WHEN (NEW.completed_at IS NOT NULL AND OLD.completed_at IS NULL)
  EXECUTE FUNCTION focus_stop_on_done();

-- Einmalig: Timer beenden, die an schon erledigten Aufgaben noch laufen (Zeit bis zum Abhaken zählt)
UPDATE focus_sessions f SET ended_at = greatest(t.completed_at, f.started_at)
FROM tasks t WHERE f.ended_at IS NULL AND f.task_id = t.id AND t.completed_at IS NOT NULL;
