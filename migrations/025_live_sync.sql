-- Echtzeit-Sync (Karte 99, 16.11.2026): Jede Änderung an Aufgaben, Spalten, Projekten und Bereichen meldet die Datenbank
-- selbst per NOTIFY. Der Server reicht das per /api/live an offene Geräte weiter. So kommen auch Änderungen von Claude-Hooks,
-- Nachtschicht, Mail-Abgleich und Connector sofort an, egal welcher Weg sie geschrieben hat. Einmal pro Anweisung, nicht pro Zeile.
CREATE OR REPLACE FUNCTION os_notify_change() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  PERFORM pg_notify('os_change', TG_TABLE_NAME);
  RETURN NULL;
END;
$fn$;

DROP TRIGGER IF EXISTS os_live_tasks ON tasks;
CREATE TRIGGER os_live_tasks AFTER INSERT OR UPDATE OR DELETE ON tasks FOR EACH STATEMENT EXECUTE FUNCTION os_notify_change();
DROP TRIGGER IF EXISTS os_live_columns ON board_columns;
CREATE TRIGGER os_live_columns AFTER INSERT OR UPDATE OR DELETE ON board_columns FOR EACH STATEMENT EXECUTE FUNCTION os_notify_change();
DROP TRIGGER IF EXISTS os_live_projects ON projects;
CREATE TRIGGER os_live_projects AFTER INSERT OR UPDATE OR DELETE ON projects FOR EACH STATEMENT EXECUTE FUNCTION os_notify_change();
DROP TRIGGER IF EXISTS os_live_areas ON areas;
CREATE TRIGGER os_live_areas AFTER INSERT OR UPDATE OR DELETE ON areas FOR EACH STATEMENT EXECUTE FUNCTION os_notify_change();
