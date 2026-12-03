import { Pool } from "pg";

// Eine Verbindung pro Prozess. Im Container zeigt DATABASE_URL auf die eigene
// Datenbank mein_os aus compose.yaml (Dienst db:5432).
const globalForDb = globalThis as unknown as { meinOsPool?: Pool };

export function db(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL fehlt");
  }
  if (!globalForDb.meinOsPool) {
    globalForDb.meinOsPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
    });
  }
  return globalForDb.meinOsPool;
}
