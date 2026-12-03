-- Etappe 4: Google Kalender.

-- Einstellungen als Schlüssel und JSON (Google-Client, Kalenderauswahl)
CREATE TABLE IF NOT EXISTS app_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Verbundenes Google-Konto. Der Refresh-Token liegt verschlüsselt (AES-256-GCM, Schlüssel APP_SECRET aus der .env).
CREATE TABLE IF NOT EXISTS google_accounts (
  id             serial PRIMARY KEY,
  email          text NOT NULL UNIQUE,
  refresh_token  text NOT NULL,
  scope          text NOT NULL DEFAULT '',
  connected_at   timestamptz NOT NULL DEFAULT now()
);
