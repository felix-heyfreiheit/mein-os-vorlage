-- Anmeldung per Passkey (Face ID / Touch ID) und Sitzungen.
-- Mein OS hat genau einen Nutzer, deshalb gibt es keine Nutzertabelle.

CREATE TABLE IF NOT EXISTS passkeys (
  id            text PRIMARY KEY,               -- Credential-ID (base64url)
  public_key    bytea NOT NULL,
  counter       bigint NOT NULL DEFAULT 0,
  transports    text[] NOT NULL DEFAULT '{}',
  device_type   text,
  backed_up     boolean,
  label         text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  text PRIMARY KEY,                 -- SHA-256 des Cookie-Werts
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  user_agent  text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions (expires_at);
