-- Pipeline der Freelance-Deals: Spiegel der Notion-Datenbank „Freelancing-Kunden“ (nur lesend).
-- Notion bleibt die Quelle. Die Spalten unter „Nur im OS“ überschreibt der Abgleich nie.
-- Kontaktdaten (Ansprechpartner, E-Mail, Telefon) werden bewusst nicht gespiegelt.
CREATE TABLE IF NOT EXISTS pipeline_deals (
  notion_id         text PRIMARY KEY,
  kunde             text NOT NULL DEFAULT '',
  phase             text NOT NULL DEFAULT '',
  auftragswert      numeric(12, 2),
  leistung          text NOT NULL DEFAULT '',
  quelle            text NOT NULL DEFAULT '',
  eingang           date,
  naechster_termin  date,
  verantwortlich    text NOT NULL DEFAULT '',
  todos             text NOT NULL DEFAULT '',
  notion_url        text NOT NULL DEFAULT '',
  notion_edited_at  timestamptz,
  synced_at         timestamptz NOT NULL DEFAULT now(),
  -- Nur im OS
  ziel_wert         numeric(12, 2),   -- was zum Ziel zählt, leer = Auftragswert aus Notion
  monatlich         numeric(12, 2),   -- laufende Betreuung pro Monat (zählt nur mit fester Laufzeit)
  laufzeit_monate   integer,          -- feste Laufzeit der Betreuung, leer = offen
  kontakt_am        date,             -- letzter Kontakt, von Hand gesetzt („Heute Kontakt“)
  snoozed_until     timestamptz       -- „Später“ in der Entscheidungs-Inbox
);
CREATE INDEX IF NOT EXISTS pipeline_deals_phase ON pipeline_deals (phase);
