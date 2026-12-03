-- Etappe 5: Chat mit Claude und Braindump.

-- Gespräche im OS. content enthält die Inhaltsblöcke der Claude-API unverändert (Text, Werkzeuge, Denkblöcke),
-- damit ein Gespräch genau so weitergeführt werden kann.
CREATE TABLE IF NOT EXISTS chats (
  id          serial PRIMARY KEY,
  title       text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id          serial PRIMARY KEY,
  chat_id     integer NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('user', 'assistant')),
  content     jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_chat ON chat_messages (chat_id, id);

-- Notizen fürs Vault: der Mac holt sie ab und legt sie in „01 Inbox“ ab.
CREATE TABLE IF NOT EXISTS vault_notes (
  id          serial PRIMARY KEY,
  title       text NOT NULL,
  content     text NOT NULL,
  source      text NOT NULL DEFAULT 'braindump',
  created_at  timestamptz NOT NULL DEFAULT now(),
  synced_at   timestamptz
);

-- Braindumps im Original, mit dem, was daraus wurde
CREATE TABLE IF NOT EXISTS braindumps (
  id          serial PRIMARY KEY,
  text        text NOT NULL,
  result      jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Vorschläge aus dem Chat, die du freigegeben oder verworfen hat (z. B. Termine)
CREATE TABLE IF NOT EXISTS chat_actions (
  tool_use_id  text PRIMARY KEY,
  status       text NOT NULL CHECK (status IN ('angelegt', 'verworfen')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
