-- Aufträge an Claude: Ziehst du eine Karte nach „Bei Claude“, startet dein Mac dafür sofort eine eigene Claude-Sitzung
-- (Läufer hooks/mein-os-nachtschicht.mjs, Teil „Aufträge“). Eine Zeile je Auftrag, Logik in src/lib/auftraege.ts.
CREATE TABLE IF NOT EXISTS claude_jobs (
  id          serial PRIMARY KEY,
  task_id     integer REFERENCES tasks(id) ON DELETE SET NULL,
  title       text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'wartet'
              CHECK (status IN ('wartet', 'laeuft', 'fertig', 'braucht_dich', 'fehler', 'abgebrochen')),
  prev_stand  text NOT NULL DEFAULT '',  -- Stand der Karte vor dem Auftrag, geht in den Auftrag ein
  session_id  text,                      -- CLI-Sitzung, vom Mac vergeben (claude --session-id)
  summary     text NOT NULL DEFAULT '',
  details     jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  started_at  timestamptz,
  ended_at    timestamptz,
  linked_at   timestamptz                -- Chat liegt in der Claude-App und hängt an der Karte
);

-- Höchstens ein offener Auftrag je Karte
CREATE UNIQUE INDEX IF NOT EXISTS claude_jobs_open ON claude_jobs (task_id) WHERE status IN ('wartet', 'laeuft');
CREATE INDEX IF NOT EXISTS claude_jobs_status ON claude_jobs (status, created_at);
