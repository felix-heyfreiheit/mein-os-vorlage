import { PROFIL } from "@/profil";
// Unterseiten der Einstellungen (11.11.2026: durchklicken statt Sprungmarken).
export const SETTINGS = [
  { slug: "", title: "Allgemein", text: "Darstellung, Bereiche, Abmelden" },
  { slug: "benachrichtigungen", title: "Benachrichtigungen", text: "Geräte, Morgen-Push, Entscheidungsfenster, App" },
  { slug: "nachtschicht", title: "Nachtschicht", text: "Startzeit und letzter Lauf" },
  { slug: "kalender", title: "Google Kalender", text: "Verbindung und Kalenderauswahl" },
  { slug: "pipeline", title: "Pipeline", text: "Notion-Abgleich und Ziel" },
  { slug: "claude", title: "Claude", text: "API-Schlüssel für Braindump, Journal, Notizen und Rückblick" },
  { slug: "connector", title: "Connector", text: `${PROFIL.os} in der Claude-App` },
  { slug: "fathom", title: "Fathom", text: "Meeting-Notizen" },
  { slug: "passkeys", title: "Passkeys", text: "Anmeldung auf deinen Geräten" },
] as const;

export type SettingsSlug = Exclude<(typeof SETTINGS)[number]["slug"], "">;

// Alte Sprungmarken (#push und so weiter) zeigen auf die neue Unterseite
export const OLD_HASH: Record<string, string> = {
  push: "benachrichtigungen",
  app: "benachrichtigungen",
  nachtschicht: "nachtschicht",
  kalender: "kalender",
  pipeline: "pipeline",
  claude: "claude",
  connector: "connector",
  fathom: "fathom",
  passkeys: "passkeys",
};

export const settingsHref = (slug: string) => (slug ? `/einstellungen/${slug}` : "/einstellungen");
