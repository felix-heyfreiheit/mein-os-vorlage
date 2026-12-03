import "server-only";
import { db } from "./db";

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const { rows } = await db().query<{ value: T }>("SELECT value FROM app_settings WHERE key = $1", [key]);
  return rows[0]?.value ?? fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db().query(
    `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}

export async function deleteSetting(key: string): Promise<void> {
  await db().query("DELETE FROM app_settings WHERE key = $1", [key]);
}
