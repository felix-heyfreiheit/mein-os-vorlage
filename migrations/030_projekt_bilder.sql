-- Titelbild pro Projekt (20.11.2026): Projekte stehen auf der Startseite als Bildkacheln.
-- Das Bild liegt in der Datenbank (im Browser verkleinert, meist unter 400 KB), damit Backups es mitnehmen.
CREATE TABLE IF NOT EXISTS project_covers (
  project_id integer PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  mime       text NOT NULL,
  data       bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS os_live_project_covers ON project_covers;
CREATE TRIGGER os_live_project_covers AFTER INSERT OR UPDATE OR DELETE ON project_covers FOR EACH STATEMENT EXECUTE FUNCTION os_notify_change();
