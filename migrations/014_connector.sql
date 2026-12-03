-- Mein OS als Connector (MCP-Server) für claude.ai, die Claude-App und Claude Code.
-- Anmeldung per OAuth 2.1 mit PKCE. Clients melden sich selbst an (Dynamic Client Registration),
-- Zugang gibt es erst nach deine Passkey und seinem Klick auf „Erlauben“.

CREATE TABLE IF NOT EXISTS oauth_clients (
  id             text PRIMARY KEY,
  secret_hash    text,                      -- nur bei client_secret_post/basic, sonst NULL (öffentlicher Client)
  name           text NOT NULL DEFAULT '',
  redirect_uris  text[] NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Eine Freigabe pro „Erlauben“. Trennen in den Einstellungen setzt revoked_at, alle Tokens fallen mit.
CREATE TABLE IF NOT EXISTS oauth_grants (
  id            serial PRIMARY KEY,
  client_id     text NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);

CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash       text PRIMARY KEY,
  grant_id        integer NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
  redirect_uri    text NOT NULL,
  code_challenge  text NOT NULL,
  expires_at      timestamptz NOT NULL,
  used_at         timestamptz
);

CREATE TABLE IF NOT EXISTS oauth_tokens (
  token_hash   text PRIMARY KEY,
  grant_id     integer NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('access', 'refresh')),
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  used_at      timestamptz                -- Refresh-Tokens gelten nur einmal (Rotation)
);
CREATE INDEX IF NOT EXISTS oauth_tokens_grant ON oauth_tokens (grant_id);
