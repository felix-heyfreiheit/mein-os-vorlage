import "server-only";
import { db } from "./db";
import { TZ } from "./format";
import { getSetting, setSetting } from "./settings";

// Mail-Abgleich (12.11.2026, zweite Fassung 13.11.2026). Gmail liest nur die geplante Aufgabe postfach-morgen
// in der Claude-App (Gmail-Connector, läuft übers Abo). Sie spricht über `mein-os mail …` mit /api/claude/mail.
// Das OS liest nie Mails und archiviert nichts. deine Posteingang bleibt seine Ablage.
//
// Ablauf je Lauf:
//   1. stand        → offene Mail-Aufgaben
//   2. abgleich     → Liste aller Threads im Posteingang; was nicht mehr drin ist, hast du selbst archiviert,
//                      die Aufgabe geht nach „Erledigt“
//   3. erledigt     → du hast geantwortet und die Sache damit erledigt: Aufgabe nach „Erledigt“
//   4. aufgabe      → nur wenn du dran ist und es wirklich zählt: anlegen oder (neue Antwort) ergänzen
//   5. postfach     → „Wartet auf Antwort“ und „Zur Kenntnis“ für die Startseite

export const THREAD_RE = /^[A-Za-z0-9_-]{6,64}$/;

export type MailStand = {
  offen: { thread: string; aufgabe: number; titel: string }[];
};

export async function mailStand(): Promise<MailStand> {
  const { rows } = await db().query<{ thread_id: string; task_id: number; title: string }>(
    `SELECT m.thread_id, m.task_id, t.title
     FROM mail_links m JOIN tasks t ON t.id = m.task_id JOIN board_columns c ON c.id = t.column_id
     WHERE c.role IS DISTINCT FROM 'done' ORDER BY m.created_at`,
  );
  return { offen: rows.map((r) => ({ thread: r.thread_id, aufgabe: r.task_id, titel: r.title })) };
}

async function aufgabeErledigt(taskId: number) {
  await db().query(
    `UPDATE tasks SET column_id = (SELECT id FROM board_columns WHERE role = 'done' ORDER BY position LIMIT 1),
            completed_at = COALESCE(completed_at, now()), updated_at = now()
     WHERE id = $1 AND EXISTS (SELECT 1 FROM board_columns WHERE role = 'done')`,
    [taskId],
  );
}

// Du hast die Mail in Gmail selbst archiviert: offene Aufgabe nach „Erledigt“.
// Nur mit der vollständigen Liste des Posteingangs aufrufen, sonst würde zu viel abgehakt.
export async function mailAbgleich(posteingang: string[]): Promise<{ erledigt: { thread: string; aufgabe: number; titel: string }[] }> {
  const drin = new Set(posteingang.filter((t) => THREAD_RE.test(t)));
  const { offen } = await mailStand();
  const weg = offen.filter((o) => !drin.has(o.thread));
  for (const o of weg) {
    await aufgabeErledigt(o.aufgabe);
    await db().query("UPDATE mail_links SET archived_at = now(), updated_at = now() WHERE thread_id = $1", [o.thread]);
  }
  return { erledigt: weg };
}

// Du hast geantwortet und die Sache ist damit erledigt (die Mail bleibt im Posteingang)
export async function mailErledigt(threads: string[]): Promise<{ erledigt: { thread: string; aufgabe: number; titel: string }[] }> {
  const ids = new Set(threads.filter((t) => THREAD_RE.test(t)));
  const { offen } = await mailStand();
  const treffer = offen.filter((o) => ids.has(o.thread));
  for (const o of treffer) await aufgabeErledigt(o.aufgabe);
  return { erledigt: treffer };
}

export type MailAufgabe = {
  thread: string;
  titel: string;
  notiz?: string;
  faellig?: string | null;
  prio?: number;
  link?: string;
  absender?: string;
  bereich?: string;
  update?: string; // neue Antwort im Thread: Satz, der an die Notiz einer offenen Aufgabe kommt
  letzte?: string; // Zeit der neuesten Nachricht im Thread (ISO)
  erzwingen?: boolean; // Du holst den Punkt selbst per „Als Aufgabe“ in die Inbox
};

export type MailAufgabeErgebnis =
  | { ok: true; aktion: "neu" | "ergaenzt" | "unveraendert"; aufgabe: number | null }
  | { ok: false; error: string };

const today = () => new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", timeZone: TZ }).format(new Date());

function parseZeit(v?: string): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 86400_000 ? null : d;
}

export async function mailAufgabe(a: MailAufgabe): Promise<MailAufgabeErgebnis> {
  if (!THREAD_RE.test(a.thread)) return { ok: false, error: "Thread-ID ungültig" };
  const titel = a.titel.trim().slice(0, 300);
  if (!titel) return { ok: false, error: "Titel fehlt" };
  const link = a.link && /^https:\/\/mail\.google\.com\//.test(a.link) ? a.link.slice(0, 500) : "";
  const absender = (a.absender ?? "").trim().slice(0, 120);
  const due = a.faellig && /^\d{4}-\d{2}-\d{2}$/.test(a.faellig) ? a.faellig : null;
  const prio = Math.max(0, Math.min(3, Number(a.prio) || 0));
  const letzte = parseZeit(a.letzte);

  const { rows: vorh } = await db().query<{ task_id: number | null; letzte_nachricht: Date | null; role: string | null }>(
    `SELECT m.task_id, m.letzte_nachricht, c.role FROM mail_links m
     LEFT JOIN tasks t ON t.id = m.task_id LEFT JOIN board_columns c ON c.id = t.column_id WHERE m.thread_id = $1`,
    [a.thread],
  );
  const v = vorh[0];
  const merken = () =>
    db().query(
      "UPDATE mail_links SET letzte_nachricht = GREATEST(letzte_nachricht, $2::timestamptz), link = COALESCE(NULLIF($3, ''), link), updated_at = now() WHERE thread_id = $1",
      [a.thread, letzte, link],
    );

  // Offene Aufgabe gibt es schon: höchstens die neue Antwort an die Notiz hängen, Titel bleibt (du darfst ihn ändern)
  if (v && v.task_id !== null && v.role !== "done") {
    if (a.update?.trim()) {
      await db().query(
        `UPDATE tasks SET notes = trim(both E'\n' from notes || E'\n\n' || $2), due_date = COALESCE($3::date, due_date), updated_at = now() WHERE id = $1`,
        [v.task_id, `Neu (${today()}): ${a.update.trim().slice(0, 2000)}`, due],
      );
      await merken();
      return { ok: true, aktion: "ergaenzt", aufgabe: v.task_id };
    }
    await merken();
    return { ok: true, aktion: "unveraendert", aufgabe: v.task_id };
  }

  // Aufgabe abgehakt oder gelöscht: nur neu anlegen, wenn seitdem eine neue Nachricht kam
  if (v && !a.erzwingen) {
    const neuer = letzte !== null && (v.letzte_nachricht === null || letzte.getTime() > new Date(v.letzte_nachricht).getTime());
    if (!neuer) return { ok: true, aktion: "unveraendert", aufgabe: v.task_id };
  }

  const notiz = [a.notiz?.trim(), absender && `Von: ${absender}`, link && `Mail: ${link}`].filter(Boolean).join("\n\n").slice(0, 20000);
  const { rows } = await db().query<{ id: number }>(
    `INSERT INTO tasks (title, notes, column_id, position, due_date, priority, source, area_id)
     SELECT $1, $2, c.id, COALESCE((SELECT max(position) FROM tasks WHERE column_id = c.id), 0) + 1, $3::date, $4, 'mail',
            (SELECT id FROM areas WHERE $5 <> '' AND lower(name) = lower($5) LIMIT 1)
     FROM board_columns c WHERE c.role = 'inbox' ORDER BY c.position LIMIT 1
     RETURNING id`,
    [titel, notiz, due, prio, (a.bereich ?? "").trim()],
  );
  if (!rows[0]) return { ok: false, error: "Keine Inbox-Spalte gefunden" };
  await db().query(
    `INSERT INTO mail_links (thread_id, task_id, link, absender, letzte_nachricht) VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, now()))
     ON CONFLICT (thread_id) DO UPDATE SET task_id = EXCLUDED.task_id, link = COALESCE(NULLIF(EXCLUDED.link, ''), mail_links.link),
       absender = EXCLUDED.absender, archived_at = NULL,
       letzte_nachricht = GREATEST(mail_links.letzte_nachricht, EXCLUDED.letzte_nachricht), updated_at = now()`,
    [a.thread, rows[0].id, link, absender, letzte],
  );
  return { ok: true, aktion: "neu", aufgabe: rows[0].id };
}

// Für die Daily Note am Abend: was heute aus dem Postfach kam und erledigt wurde
export async function mailTag(datum: string) {
  const { rows } = await db().query<{ id: number; title: string; neu: boolean; erledigt: boolean; offen: boolean }>(
    `SELECT t.id, t.title,
            (t.created_at AT TIME ZONE $2)::date = $1::date AS neu,
            (t.completed_at AT TIME ZONE $2)::date = $1::date AS erledigt,
            c.role IS DISTINCT FROM 'done' AS offen
     FROM tasks t JOIN board_columns c ON c.id = t.column_id
     WHERE t.source = 'mail' ORDER BY t.created_at`,
    [datum, TZ],
  );
  return {
    datum,
    neu: rows.filter((r) => r.neu).map((r) => ({ id: r.id, titel: r.title })),
    erledigt: rows.filter((r) => r.erledigt).map((r) => ({ id: r.id, titel: r.title })),
    offen: rows.filter((r) => r.offen).length,
  };
}

// Zusammenfassung des letzten Laufs für die Startseite (keine Mailtexte, nur kurze Einordnung)
// warten: Du hast zuletzt geschrieben, jemand anderes ist dran. kenntnis: wichtig, aber kein To-do.
export type PostfachPunkt = { thread: string; titel: string; detail: string; von: string; link: string; seit: string };
export type Postfach = { erstellt: string; warten: PostfachPunkt[]; kenntnis: PostfachPunkt[]; notiz: string; posteingang: number | null };

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

function cleanPunkte(v: unknown, max: number): PostfachPunkt[] {
  const list = Array.isArray(v) ? v : [];
  return list.slice(0, max).map((k: Record<string, unknown>) => ({
    thread: THREAD_RE.test(String(k?.thread ?? "")) ? String(k.thread) : "",
    titel: clip(k?.titel, 120),
    detail: clip(k?.detail, 300),
    von: clip(k?.von, 80),
    link: /^https:\/\/mail\.google\.com\//.test(String(k?.link ?? "")) ? clip(k?.link, 500) : "",
    seit: /^\d{4}-\d{2}-\d{2}$/.test(String(k?.seit ?? "")) ? String(k.seit) : "",
  })).filter((k) => k.titel);
}

export function cleanPostfach(b: Record<string, unknown>): Postfach {
  return {
    erstellt: new Date().toISOString(),
    warten: cleanPunkte(b.warten, 8),
    kenntnis: cleanPunkte(b.kenntnis, 6),
    notiz: clip(b.notiz, 600),
    posteingang: Number.isFinite(Number(b.posteingang)) && b.posteingang !== null && b.posteingang !== undefined ? Number(b.posteingang) : null,
  };
}

// Ältere Stände (vor dem 13.11.) haben kein warten
export const getPostfach = async () => {
  const p = await getSetting<Postfach | null>("postfach", null);
  return p ? { ...p, warten: p.warten ?? [], kenntnis: (p.kenntnis ?? []).map((k) => ({ ...k, thread: k.thread ?? "", seit: k.seit ?? "" })) } : null;
};
export const savePostfach = (p: Postfach) => setSetting("postfach", p);

// Du holst einen Punkt per „Als Aufgabe“ in die Inbox; er verschwindet dann aus dem Postfach-Bereich
export async function postfachAlsAufgabe(liste: "warten" | "kenntnis", index: number) {
  const p = await getPostfach();
  const punkt = p?.[liste]?.[index];
  if (!p || !punkt) return { ok: false as const, error: "Punkt nicht gefunden" };
  let aufgabe: number | null = null;
  if (punkt.thread) {
    const r = await mailAufgabe({ thread: punkt.thread, titel: punkt.titel, notiz: punkt.detail, link: punkt.link, absender: punkt.von, erzwingen: true });
    if (!r.ok) return r;
    aufgabe = r.aufgabe;
  } else {
    const notiz = [punkt.detail, punkt.von && `Von: ${punkt.von}`, punkt.link && `Mail: ${punkt.link}`].filter(Boolean).join("\n\n");
    const { rows } = await db().query<{ id: number }>(
      `INSERT INTO tasks (title, notes, column_id, position, source)
       SELECT $1, $2, c.id, COALESCE((SELECT max(position) FROM tasks WHERE column_id = c.id), 0) + 1, 'mail'
       FROM board_columns c WHERE c.role = 'inbox' ORDER BY c.position LIMIT 1 RETURNING id`,
      [punkt.titel, notiz],
    );
    aufgabe = rows[0]?.id ?? null;
  }
  const rest = { ...p, [liste]: p[liste].filter((_, i) => i !== index) };
  await savePostfach(rest);
  return { ok: true as const, aufgabe };
}


export async function openMailTasks(limit = 5) {
  const { rows } = await db().query<{ id: number; title: string; due: string | null; link: string }>(
    `SELECT t.id, t.title, to_char(t.due_date, 'YYYY-MM-DD') AS due, m.link
     FROM mail_links m JOIN tasks t ON t.id = m.task_id JOIN board_columns c ON c.id = t.column_id
     WHERE c.role IS DISTINCT FROM 'done'
     ORDER BY t.due_date NULLS LAST, t.priority DESC, t.created_at DESC`,
  );
  return { total: rows.length, items: rows.slice(0, limit) };
}
