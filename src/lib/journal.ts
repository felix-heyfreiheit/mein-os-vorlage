import "server-only";
import { unseal } from "./crypto";
import { db } from "./db";
import { todayISO } from "./format";
import {
  cleanEntry,
  cleanReflection,
  entryHasContent,
  type JournalArea,
  type LegacyJournal,
  type MigratedJournal,
  type VaultEntry,
  type VaultReflection,
  type VaultThought,
} from "./journal-shared";
import { getSetting, setSetting } from "./settings";

// Journal (Karte 18) im Tresor (seit 29.11.2026): Morgen-Check-in, Gedanken und Wochenreflexion.
// Der Inhalt ist im Browser verschlüsselt (Schlüssel der gesperrten Notizen, src/lib/notiz-schloss.ts).
// Der Server speichert nur Geheimtexte und liest sie nie. Claude kommt an nichts davon heran.
// Lesbar bleiben Tag, Woche und Status (abgeschlossen ja oder nein).

export type { JournalArea } from "./journal-shared";

// ---------- Bereiche (Kacheln „Worauf konzentrierst du dich?“, nur Namen und Symbole) ----------

export async function listJournalAreas(includeHidden = false): Promise<JournalArea[]> {
  const { rows } = await db().query(
    `SELECT id, name, icon, color, position, hidden FROM journal_areas ${includeHidden ? "" : "WHERE NOT hidden"} ORDER BY position, id`,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, icon: r.icon, color: r.color, position: r.position, hidden: r.hidden, uses: 0 }));
}

export async function createJournalArea(input: { name: string; icon: string; color: string | null }): Promise<JournalArea> {
  const name = input.name.trim().slice(0, 40);
  if (!name) throw new Error("Name fehlt");
  const { rows } = await db().query(
    `INSERT INTO journal_areas (name, icon, color, position)
     VALUES ($1, $2, $3, coalesce((SELECT max(position) FROM journal_areas), 0) + 1)
     ON CONFLICT (lower(name)) DO UPDATE SET hidden = false
     RETURNING id, name, icon, color, position, hidden`,
    [name, input.icon, input.color],
  );
  const r = rows[0];
  return { id: r.id, name: r.name, icon: r.icon, color: r.color, position: r.position, hidden: r.hidden, uses: 0 };
}

export async function updateJournalArea(id: number, patch: { name?: string; icon?: string; color?: string | null; hidden?: boolean }): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (col: string, v: unknown) => {
    values.push(v);
    sets.push(`${col} = $${values.length}`);
  };
  if (patch.name !== undefined) add("name", patch.name.trim().slice(0, 40));
  if (patch.icon !== undefined) add("icon", patch.icon);
  if (patch.color !== undefined) add("color", patch.color);
  if (patch.hidden !== undefined) add("hidden", patch.hidden);
  if (!sets.length) return;
  values.push(id);
  await db().query(`UPDATE journal_areas SET ${sets.join(", ")} WHERE id = $${values.length}`, values);
}

// ---------- Tresor lesen (nur Geheimtexte) ----------

export type Vault = { entries: VaultEntry[]; thoughts: VaultThought[]; reflections: VaultReflection[]; legacy: number };

// Alles für die Journal-Seite. Alte Zeilen ohne cipher zählen nur, ihr Inhalt kommt erst beim Umziehen.
export async function readVault(): Promise<Vault> {
  const [entries, thoughts, reflections, legacy] = await Promise.all([
    db().query(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, cipher, done_at, updated_at FROM journal_entries
       WHERE cipher IS NOT NULL ORDER BY day DESC LIMIT 1000`,
    ),
    db().query("SELECT id, cipher, created_at FROM journal_thoughts WHERE cipher IS NOT NULL ORDER BY created_at DESC LIMIT 300"),
    db().query(
      "SELECT to_char(week_start, 'YYYY-MM-DD') AS week_start, cipher, done_at FROM weekly_reflections ORDER BY week_start DESC LIMIT 200",
    ),
    legacyCount(),
  ]);
  return {
    entries: entries.rows.map((r) => ({ day: r.day, cipher: r.cipher, doneAt: r.done_at?.toISOString() ?? null, updatedAt: r.updated_at.toISOString() })),
    thoughts: thoughts.rows.map((r) => ({ id: r.id, cipher: r.cipher, createdAt: r.created_at.toISOString() })),
    reflections: reflections.rows.map((r) => ({ weekStart: r.week_start, cipher: r.cipher, doneAt: r.done_at?.toISOString() ?? null })),
    legacy,
  };
}

export async function getVaultEntry(day: string): Promise<VaultEntry | null> {
  const { rows } = await db().query(
    "SELECT to_char(day, 'YYYY-MM-DD') AS day, cipher, done_at, updated_at FROM journal_entries WHERE day = $1",
    [day],
  );
  const r = rows[0];
  return r ? { day: r.day, cipher: r.cipher, doneAt: r.done_at?.toISOString() ?? null, updatedAt: r.updated_at.toISOString() } : null;
}

// Geheimtexte der letzten Tage (Check-in zählt daraus im Browser die häufigsten Bereiche)
export async function recentEntries(days: number, today = todayISO()): Promise<VaultEntry[]> {
  const { rows } = await db().query(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, cipher, done_at, updated_at FROM journal_entries
     WHERE cipher IS NOT NULL AND day >= $1::date - $2::int ORDER BY day DESC`,
    [today, days],
  );
  return rows.map((r) => ({ day: r.day, cipher: r.cipher, doneAt: r.done_at?.toISOString() ?? null, updatedAt: r.updated_at.toISOString() }));
}

// ---------- Tresor schreiben ----------

// Der ganze Check-in als ein Geheimtext. Alte Klartext-Spalten werden dabei geleert.
const CLEAR_ENTRY =
  "energy = NULL, fokus = '{}', gedanken = '', dankbar = '', freude = '', verantwortung = '', suggestions = '\"\"'::jsonb, analyzed_at = NULL, privat = true";

export async function saveEntryCipher(day: string, cipher: string): Promise<VaultEntry> {
  await db().query(
    `INSERT INTO journal_entries (day, cipher, privat) VALUES ($1, $2, true)
     ON CONFLICT (day) DO UPDATE SET cipher = EXCLUDED.cipher, ${CLEAR_ENTRY}, updated_at = now()`,
    [day, cipher],
  );
  return (await getVaultEntry(day))!;
}

export async function finishEntry(day: string): Promise<void> {
  await db().query("UPDATE journal_entries SET done_at = coalesce(done_at, now()), updated_at = now() WHERE day = $1", [day]);
}

export async function deleteEntry(day: string): Promise<void> {
  await db().query("DELETE FROM journal_entries WHERE day = $1", [day]);
}

export async function addThoughtCipher(cipher: string): Promise<VaultThought> {
  const { rows } = await db().query("INSERT INTO journal_thoughts (body, cipher, privat) VALUES ('', $1, true) RETURNING id, cipher, created_at", [cipher]);
  return { id: rows[0].id, cipher: rows[0].cipher, createdAt: rows[0].created_at.toISOString() };
}

export async function deleteThought(id: number): Promise<void> {
  await db().query("DELETE FROM journal_thoughts WHERE id = $1", [id]);
}

export async function saveReflectionCipher(week: string, cipher: string): Promise<void> {
  await db().query(
    `INSERT INTO weekly_reflections (week_start, cipher, privat) VALUES ($1, $2, true)
     ON CONFLICT (week_start) DO UPDATE SET cipher = EXCLUDED.cipher, rating = NULL, answers = '', privat = true, updated_at = now()`,
    [week, cipher],
  );
}

export async function finishReflection(week: string, done: boolean): Promise<void> {
  await db().query("INSERT INTO weekly_reflections (week_start, privat) VALUES ($1, true) ON CONFLICT (week_start) DO NOTHING", [week]);
  await db().query(`UPDATE weekly_reflections SET done_at = ${done ? "coalesce(done_at, now())" : "NULL"}, updated_at = now() WHERE week_start = $1`, [
    week,
  ]);
}

// ---------- Umzug alter Einträge in den Tresor ----------

function dec(s: string | null): string {
  if (!s) return "";
  try {
    return unseal(s);
  } catch {
    return "";
  }
}

// Zeilen ohne cipher, aber mit Inhalt (Texte, Energie, Bereiche oder Note)
export async function legacyCount(): Promise<number> {
  const { rows } = await db().query(
    `SELECT
       (SELECT count(*) FROM journal_entries WHERE cipher IS NULL AND (energy IS NOT NULL OR fokus <> '{}' OR gedanken <> '' OR dankbar <> '' OR freude <> '' OR verantwortung <> ''))
     + (SELECT count(*) FROM journal_thoughts WHERE cipher IS NULL)
     + (SELECT count(*) FROM weekly_reflections WHERE cipher IS NULL AND (rating IS NOT NULL OR answers <> '')) AS n`,
  );
  return Number(rows[0].n);
}

// Einmal an den Browser (nur mit Sitzung), der verschlüsselt und schickt die Geheimtexte zurück
export async function legacyJournal(): Promise<LegacyJournal> {
  const [e, t, r] = await Promise.all([
    db().query(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, energy, fokus, gedanken, dankbar, freude, verantwortung FROM journal_entries
       WHERE cipher IS NULL ORDER BY day`,
    ),
    db().query("SELECT id, body FROM journal_thoughts WHERE cipher IS NULL ORDER BY id"),
    db().query("SELECT to_char(week_start, 'YYYY-MM-DD') AS week_start, rating, answers FROM weekly_reflections WHERE cipher IS NULL ORDER BY week_start"),
  ]);
  const answers = (s: string) => {
    const raw = dec(s);
    try {
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };
  return {
    entries: e.rows
      .map((x) => ({
        day: x.day as string,
        content: cleanEntry({
          energy: x.energy,
          fokus: x.fokus,
          gedanken: dec(x.gedanken),
          dankbar: dec(x.dankbar),
          freude: dec(x.freude),
          verantwortung: dec(x.verantwortung),
        }),
      }))
      .filter((x) => entryHasContent(x.content)),
    thoughts: t.rows.map((x) => ({ id: x.id as number, content: { body: dec(x.body) } })),
    reflections: r.rows
      .map((x) => ({ weekStart: x.week_start as string, content: cleanReflection({ rating: x.rating, answers: answers(x.answers) }) }))
      .filter((x) => x.content.rating !== null || Object.values(x.content.answers).some((v) => (Array.isArray(v) ? v.some(Boolean) : !!v))),
  };
}

// Geheimtexte übernehmen und den alten Inhalt leeren. Nur Zeilen, die noch nicht umgezogen sind.
export async function storeMigrated(m: MigratedJournal): Promise<number> {
  const client = await db().connect();
  let n = 0;
  try {
    await client.query("BEGIN");
    for (const x of m.entries) {
      const r = await client.query(`UPDATE journal_entries SET cipher = $2, ${CLEAR_ENTRY}, updated_at = now() WHERE day = $1 AND cipher IS NULL`, [x.day, x.cipher]);
      n += r.rowCount ?? 0;
    }
    for (const x of m.thoughts) {
      const r = await client.query(
        "UPDATE journal_thoughts SET cipher = $2, body = '', privat = true, suggestions = '\"\"'::jsonb, analyzed_at = NULL WHERE id = $1 AND cipher IS NULL",
        [x.id, x.cipher],
      );
      n += r.rowCount ?? 0;
    }
    for (const x of m.reflections) {
      const r = await client.query(
        "UPDATE weekly_reflections SET cipher = $2, rating = NULL, answers = '', privat = true, updated_at = now() WHERE week_start = $1 AND cipher IS NULL",
        [x.weekStart, x.cipher],
      );
      n += r.rowCount ?? 0;
    }
    // Angefangene Check-ins ohne Inhalt: nichts zu verschlüsseln, alte Vorschläge trotzdem weg
    await client.query(`UPDATE journal_entries SET ${CLEAR_ENTRY} WHERE cipher IS NULL`);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return n;
}

// ---------- Ohne Inhalt: nur ob heute schon ein Check-in da ist (Morgen-Push) ----------

export async function todayCheckin(today = todayISO()): Promise<{ done: boolean; started: boolean }> {
  const { rows } = await db().query("SELECT done_at FROM journal_entries WHERE day = $1", [today]);
  return { done: !!rows[0]?.done_at, started: !!rows[0] };
}

// ---------- Einstellungen ----------

export type JournalPrefs = { pushCheckin: boolean };
const DEFAULT_PREFS: JournalPrefs = { pushCheckin: true };

export async function journalPrefs(): Promise<JournalPrefs> {
  return { ...DEFAULT_PREFS, ...(await getSetting<Partial<JournalPrefs>>("journal", {})) };
}

export async function saveJournalPrefs(p: JournalPrefs): Promise<void> {
  await setSetting("journal", p);
}
