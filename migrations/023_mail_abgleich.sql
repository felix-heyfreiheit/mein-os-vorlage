-- Mail-Abgleich (12.11.2026): Die geplante Aufgabe postfach-morgen in der Claude-App liest Gmail dreimal am Tag
-- und legt für jede wichtige Mail genau eine Aufgabe an (Quelle „mail“, Tag „E-Mail“ auf der Karte).
-- Eine Zeile pro Gmail-Thread. Sie bleibt, wenn die Aufgabe gelöscht wird (task_id NULL), damit nichts doppelt entsteht.
-- archived_at: Mail ist in Gmail archiviert (von dir selbst oder vom Lauf, nachdem du die Aufgabe abgehakt hat).
CREATE TABLE IF NOT EXISTS mail_links (
  thread_id    text PRIMARY KEY CHECK (thread_id ~ '^[A-Za-z0-9_-]{6,64}$'),
  task_id      integer REFERENCES tasks(id) ON DELETE SET NULL,
  link         text NOT NULL DEFAULT '',
  absender     text NOT NULL DEFAULT '',
  archived_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mail_links_task ON mail_links (task_id);
