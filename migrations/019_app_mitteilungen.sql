-- Mitteilungen für die Mac-App: alles, was als Web-Push rausgeht, landet auch hier.
-- Die App fragt regelmäßig nach neuen Einträgen und zeigt sie als Mac-Mitteilung.
CREATE TABLE IF NOT EXISTS app_notifications (
  id serial PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  url text NOT NULL DEFAULT '/',
  tag text NOT NULL DEFAULT 'mein-os',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_notifications_created_idx ON app_notifications (created_at);
