// Spielt alle SQL-Dateien aus migrations/ einmal ein, in Namensreihenfolge.
// Läuft im Container vor dem Next-Server (siehe Dockerfile), als reines Node-Skript.
// Grund: Beim Migrieren aus dem Next-Instrumentation-Hook scheiterte die Verbindung
// zum Server-Postgres mit „invalid message format“ (10.11.2026), reines Node läuft.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

if (!process.env.DATABASE_URL) {
  console.warn("[migrate] DATABASE_URL fehlt, übersprungen");
  process.exit(0);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("SELECT pg_advisory_lock(727001)");
  await client.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  const dir = path.join(process.cwd(), "migrations");
  // Versteckte Dateien auslassen (z. B. macOS-Begleitdateien „._001_….sql“ aus tar)
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql") && !f.startsWith(".")).sort();
  const { rows } = await client.query("SELECT name FROM schema_migrations");
  const done = new Set(rows.map((r) => r.name));
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(path.join(dir, file), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      console.log(`[migrate] ${file} eingespielt`);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  }
  console.log("[migrate] Datenbank aktuell");
} finally {
  await client.query("SELECT pg_advisory_unlock(727001)").catch(() => {});
  await client.end();
}
