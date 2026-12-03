-- Etappe 3: Claude-Sessions melden sich selbst aufs Board.

-- Stand von Claude an der Karte (automatisch, getrennt von deine Notizen)
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS stand text NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS stand_at timestamptz;

CREATE TABLE IF NOT EXISTS claude_sessions (
  cli_session_id    text PRIMARY KEY,                 -- session_id aus dem Hook
  local_session_id  text,                             -- ID der Desktop-App (für den Direktlink)
  title             text NOT NULL DEFAULT '',
  cwd               text NOT NULL DEFAULT '',
  status            text NOT NULL DEFAULT 'bereit'
                    CHECK (status IN ('bereit', 'laeuft', 'wartet', 'fertig', 'beendet')),
  stand             text NOT NULL DEFAULT '',
  needs_action      text NOT NULL DEFAULT '',
  scheduled_task    text,                             -- gesetzt bei Routinen
  task_id           integer REFERENCES tasks(id) ON DELETE SET NULL,
  auto_title        text NOT NULL DEFAULT '',         -- zuletzt automatisch gesetzter Kartentitel
  started_at        timestamptz NOT NULL DEFAULT now(),
  last_event_at     timestamptz NOT NULL DEFAULT now(),
  ended_at          timestamptz
);
CREATE INDEX IF NOT EXISTS claude_sessions_last_event ON claude_sessions (last_event_at DESC);
CREATE INDEX IF NOT EXISTS claude_sessions_task ON claude_sessions (task_id);
