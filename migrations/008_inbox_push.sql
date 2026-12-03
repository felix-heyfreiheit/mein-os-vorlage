-- Entscheidungs-Inbox und Push-Benachrichtigungen.

-- „Später“: eine Entscheidung bis zum nächsten Fenster zurückstellen
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS snoozed_until timestamptz;

-- Geräte, die Push bekommen (Mac, iPhone)
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          serial PRIMARY KEY,
  endpoint    text NOT NULL UNIQUE,
  p256dh      text NOT NULL,
  auth        text NOT NULL,
  label       text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_ok_at  timestamptz
);
