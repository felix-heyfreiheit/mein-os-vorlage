// Wer dieses OS nutzt. Das ist die eine Datei, die du beim Einrichten anpasst (Anleitung: EINRICHTEN.md).
// Alles hier ist öffentlich im Code sichtbar, also keine Schlüssel, Passwörter oder privaten Daten eintragen.
// Schlüssel und Zugänge stehen nur in der .env auf dem Server oder verschlüsselt in den Einstellungen der App.

export const PROFIL = {
  // Vorname: Begrüßung, Push-Nachrichten, Texte an Claude („Guten Morgen, Alex“)
  name: "Alex",
  // Besitzform für Texte wie „Alex' Board“
  genitiv: "Alex'",
  // Für den Passkey (zeigt der Passwort-Manager an)
  vollerName: "Alex",
  // Name der App: Seitenleiste, App-Symbol, Browser-Tab, Connector in claude.ai
  os: "Mein OS",
  // Zweite Person, der Aufgaben gehören können (Feld „Verantwortlich“), plus Initiale im Avatar
  partner: "Partner",
  partnerInitiale: "P",
  // Eigenes Foto für den Avatar: Datei nach public/ legen (z. B. public/ich.jpg) und hier "/ich.jpg" eintragen. null = Initiale
  foto: null as string | null,
  // Zeitzone, in der „heute“ gilt. Liste: https://en.wikipedia.org/wiki/List_of_tz_database_time_zones
  zeitzone: "Europe/Berlin",
  // Zweite Uhr im Kalender (Heimat). Gleich wie zeitzone, wenn du nur eine willst.
  heimatZeitzone: "Europe/Berlin",
  // Ort neben der Uhrzeit auf der Startseite
  ort: "",
  // Welche Bereiche im Menü stehen. Abgeschaltete Bereiche bleiben im Code und lassen sich jederzeit wieder einschalten.
  module: {
    pipeline: false, // Freelance-Pipeline als Spiegel einer Notion-Datenbank
  },
  // Kurzer Kontext für Claude bei Braindump, Journal, Notizen und Wochenrückblick (läuft über deinen API-Schlüssel).
  // Bewusst knapp halten, damit der Cache greift. Kein Datum hier.
  kontext: `Alex ist selbstständig und nutzt dieses OS für Aufgaben, Projekte, Ziele und Gewohnheiten. Hier in zwei, drei Sätzen eintragen, wer du bist, woran du arbeitest und wie Claude dir schreiben soll.`,
};
