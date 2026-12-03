import "server-only";
import { seal, unseal } from "./crypto";
import { db } from "./db";
import { fmtDay, todayISO } from "./format";
import { deleteSetting, getSetting, setSetting } from "./settings";

// Pipeline der Freelance-Deals. Quelle ist eine Notion-Datenbank mit deinen Kunden-Deals (in den Einstellungen verbinden).
// Das OS liest sie nur (interne Integration mit Lesezugriff) und spiegelt sie in pipeline_deals.
// Kontaktdaten (Ansprechpartner, E-Mail, Telefon) werden nicht gelesen.

export { PHASES, WON, OFFER, CLOSED } from "./pipeline-phases";
import { PHASES, WON, OFFER, CLOSED } from "./pipeline-phases";
import { PROFIL } from "@/profil";

export type PipelineSettings = {
  databaseId: string;
  ziel: number; // Auftragsvolumen in Euro netto
  ab: string; // zählt ab diesem Eingang (JJJJ-MM-TT)
  bis: string; // Stichtag des Ziels
  tage: number; // ab so vielen Tagen ohne Kontakt wird ein offener Deal gelb
};

export const DEFAULT_PIPELINE: PipelineSettings = {
  databaseId: "",
  ziel: 25000,
  ab: "2026-01-01",
  bis: "2026-12-31",
  tage: 7,
};

// Deals in Umsetzung brauchen seltener Kontakt als offene Leads
const STALE_FACTOR_WON = 2;
const SYNC_EVERY_MIN = 30;

type KeySetting = { key: string; hint: string };
type SyncState = { lastSync?: string; lastTry?: string; lastError?: string | null; count?: number };

export async function pipelineSettings(): Promise<PipelineSettings> {
  return { ...DEFAULT_PIPELINE, ...(await getSetting<Partial<PipelineSettings>>("pipeline", {})) };
}

export async function savePipelineSettings(s: PipelineSettings): Promise<void> {
  await setSetting("pipeline", s);
}

export async function notionKeyHint(): Promise<string | null> {
  const s = await getSetting<KeySetting | null>("notion_key", null);
  return s?.hint ?? null;
}

export async function saveNotionKey(key: string): Promise<void> {
  await setSetting("notion_key", { key: seal(key), hint: `…${key.slice(-4)}` });
}

export async function removeNotionKey(): Promise<void> {
  await deleteSetting("notion_key");
}

export async function syncState(): Promise<SyncState> {
  return getSetting<SyncState>("pipeline_state", {});
}

// ---------- Notion ----------

const NOTION = "https://api.notion.com/v1";
const NOTION_VERSION = "2025-09-03";

class NotionError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function notion<T>(token: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${NOTION}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
    throw new NotionError(res.status, j.code || j.message || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export function notionErrorText(err: unknown): string {
  if (err instanceof NotionError) {
    if (err.status === 401) return "Notion lehnt den Schlüssel ab. Bitte in den Einstellungen prüfen.";
    if (err.status === 403 || err.status === 404)
      return "Notion findet die Datenbank nicht. Ist die Integration mit deiner Kunden-Datenbank verbunden (… oben rechts, Verbindungen)?";
    if (err.status === 429) return "Notion bremst gerade. Später noch einmal.";
    return `Notion antwortet mit Fehler ${err.status}.`;
  }
  if (err instanceof Error && err.message === "kein-schluessel") return "Noch kein Notion-Schlüssel eingetragen.";
  return "Notion ist gerade nicht erreichbar.";
}

// Notion-Felder in Text, Zahl oder Datum umwandeln, egal welcher Typ in der Datenbank steckt
type Prop = { type: string; [k: string]: unknown };
type RichText = { plain_text?: string }[];

function propText(p: Prop | undefined): string {
  if (!p) return "";
  const v = p[p.type] as unknown;
  switch (p.type) {
    case "title":
    case "rich_text":
      return ((v as RichText) ?? []).map((t) => t.plain_text ?? "").join("").trim();
    case "select":
    case "status":
      return ((v as { name?: string } | null)?.name ?? "").trim();
    case "multi_select":
      return ((v as { name?: string }[]) ?? []).map((x) => x.name).filter(Boolean).join(", ");
    case "people":
      return ((v as { name?: string }[]) ?? []).map((x) => x.name).filter(Boolean).join(", ");
    case "number":
      return v == null ? "" : String(v);
    case "checkbox":
      return v ? "ja" : "";
    case "url":
      return (v as string) ?? "";
    case "date":
      return (v as { start?: string } | null)?.start ?? "";
    case "created_time":
    case "last_edited_time":
      return (v as string) ?? "";
    case "formula": {
      const f = v as { type: string; [k: string]: unknown };
      return f ? String(f[f.type] ?? "") : "";
    }
    case "rollup": {
      const r = v as { type: string; number?: number; array?: Prop[] };
      if (r?.type === "number") return r.number == null ? "" : String(r.number);
      if (r?.type === "array") return (r.array ?? []).map(propText).filter(Boolean).join(", ");
      return "";
    }
    default:
      return "";
  }
}

function propNumber(p: Prop | undefined): number | null {
  if (!p) return null;
  if (p.type === "number") return typeof p.number === "number" ? p.number : null;
  // Auftragswert als Text („8.000 €“): Ziffern herauslesen, deutsches Format
  const t = propText(p).replace(/\s|€|EUR/gi, "");
  if (!t) return null;
  const n = Number(t.replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function propDate(p: Prop | undefined): string | null {
  const t = propText(p);
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : null;
}

// Feld per Name finden, Groß- und Kleinschreibung und Bindestriche egal
function pick(props: Record<string, Prop>, ...names: string[]): Prop | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[\s\-_]/g, "");
  const wanted = names.map(norm);
  for (const [k, v] of Object.entries(props)) if (wanted.includes(norm(k))) return v;
  return undefined;
}

type Page = { id: string; url: string; last_edited_time: string; in_trash?: boolean; archived?: boolean; properties: Record<string, Prop> };

function mapPage(p: Page) {
  const props = p.properties;
  const titleProp = pick(props, "Kunde") ?? Object.values(props).find((x) => x.type === "title");
  return {
    notionId: p.id,
    kunde: propText(titleProp) || "Ohne Namen",
    phase: propText(pick(props, "Phase", "Status")),
    auftragswert: propNumber(pick(props, "Auftragswert", "Wert")),
    leistung: propText(pick(props, "Leistung")).slice(0, 200),
    quelle: propText(pick(props, "Quelle")).slice(0, 200),
    eingang: propDate(pick(props, "Eingang")),
    naechsterTermin: propDate(pick(props, "Nächster Termin", "Naechster Termin")),
    verantwortlich: propText(pick(props, "Verantwortlich")).slice(0, 200),
    todos: propText(pick(props, "To-dos", "Todos", "To-Do", "Nächster Schritt")).slice(0, 600),
    url: p.url,
    editedAt: p.last_edited_time,
  };
}

async function notionToken(): Promise<string> {
  const s = await getSetting<KeySetting | null>("notion_key", null);
  if (!s?.key) throw new Error("kein-schluessel");
  return unseal(s.key);
}

// Ab Notion-Version 2025-09-03 hat eine Datenbank eine oder mehrere Datenquellen. Wir lesen die erste.
async function dataSourceId(token: string, databaseId: string): Promise<string> {
  try {
    const d = await notion<{ data_sources?: { id: string }[] }>(token, `/databases/${databaseId}`);
    if (d.data_sources?.[0]?.id) return d.data_sources[0].id;
  } catch (err) {
    if (!(err instanceof NotionError && err.status === 404)) throw err;
  }
  // Vielleicht ist die eingetragene ID schon die Datenquelle
  await notion(token, `/data_sources/${databaseId}`);
  return databaseId;
}

export async function syncPipeline(): Promise<{ count: number }> {
  const state = await syncState();
  try {
    const token = await notionToken();
    const s = await pipelineSettings();
    if (!s.databaseId) throw new Error("Noch keine Notion-Datenbank eingetragen (Einstellungen, Pipeline).");
    const ds = await dataSourceId(token, s.databaseId.replace(/-/g, ""));
    const pages: Page[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 20; i++) {
      const r = await notion<{ results: Page[]; has_more: boolean; next_cursor: string | null }>(token, `/data_sources/${ds}/query`, {
        page_size: 100,
        ...(cursor ? { start_cursor: cursor } : {}),
      });
      pages.push(...r.results);
      if (!r.has_more || !r.next_cursor) break;
      cursor = r.next_cursor;
    }
    const deals = pages.filter((p) => !p.in_trash && !p.archived).map(mapPage);
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      for (const d of deals) {
        await client.query(
          `INSERT INTO pipeline_deals (notion_id, kunde, phase, auftragswert, leistung, quelle, eingang, naechster_termin, verantwortlich, todos, notion_url, notion_edited_at, synced_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now())
           ON CONFLICT (notion_id) DO UPDATE SET kunde = EXCLUDED.kunde, phase = EXCLUDED.phase, auftragswert = EXCLUDED.auftragswert,
             leistung = EXCLUDED.leistung, quelle = EXCLUDED.quelle, eingang = EXCLUDED.eingang, naechster_termin = EXCLUDED.naechster_termin,
             verantwortlich = EXCLUDED.verantwortlich, todos = EXCLUDED.todos, notion_url = EXCLUDED.notion_url,
             notion_edited_at = EXCLUDED.notion_edited_at, synced_at = now()`,
          [d.notionId, d.kunde, d.phase, d.auftragswert, d.leistung, d.quelle, d.eingang, d.naechsterTermin, d.verantwortlich, d.todos, d.url, d.editedAt],
        );
      }
      // In Notion gelöschte Deals fallen raus (nur nach vollständigem Abgleich)
      await client.query("DELETE FROM pipeline_deals WHERE NOT (notion_id = ANY($1::text[]))", [deals.map((d) => d.notionId)]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    await setSetting("pipeline_state", { lastSync: new Date().toISOString(), lastError: null, count: deals.length });
    return { count: deals.length };
  } catch (err) {
    const text = notionErrorText(err);
    await setSetting("pipeline_state", { ...state, lastError: text, lastTry: new Date().toISOString() });
    throw err;
  }
}

// Aus dem Zeitplan: alle 30 Minuten, nur wenn ein Schlüssel eingetragen ist
export async function maybeSyncPipeline(now = new Date()): Promise<void> {
  if (!(await notionKeyHint())) return;
  const state = await syncState();
  const last = Math.max(state.lastSync ? Date.parse(state.lastSync) : 0, state.lastTry ? Date.parse(state.lastTry) : 0);
  if (now.getTime() - last < SYNC_EVERY_MIN * 60_000) return;
  await syncPipeline().catch((err) => console.error("Pipeline:", notionErrorText(err)));
}

// ---------- Lesen ----------

export type Deal = {
  id: string;
  kunde: string;
  phase: string;
  auftragswert: number | null;
  zielWert: number | null; // Überschreibung im OS
  monatlich: number | null;
  laufzeitMonate: number | null;
  zaehlt: number; // was davon zum Ziel zählt
  leistung: string;
  quelle: string;
  eingang: string | null;
  naechsterTermin: string | null;
  verantwortlich: string;
  naechsterSchritt: string;
  url: string;
  letzterKontakt: string | null; // JJJJ-MM-TT
  tageSeitKontakt: number | null;
  liegt: boolean; // gelb, gehört in die Entscheidungs-Inbox
  snoozedUntil: string | null;
};

type Row = {
  notion_id: string; kunde: string; phase: string; auftragswert: number | null; ziel_wert: number | null; monatlich: number | null;
  laufzeit_monate: number | null; leistung: string; quelle: string; eingang: string | null; naechster_termin: string | null;
  verantwortlich: string; todos: string; notion_url: string; kontakt: string | null; snoozed_until: Date | null;
};

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

// Zählregel (10.11.2026): Zum Ziel zählt der Projektwert. Monatsbetreuungen nur mit fester Laufzeit.
export function countedValue(r: { auftragswert: number | null; zielWert: number | null; monatlich: number | null; laufzeitMonate: number | null }): number {
  const base = r.zielWert ?? r.auftragswert ?? 0;
  const monthly = r.monatlich && r.laufzeitMonate ? r.monatlich * r.laufzeitMonate : 0;
  return base + monthly;
}

function nextStep(r: Row, today: string): string {
  const first = r.todos.split(/\n|;|,\s(?=[A-ZÄÖÜ])/).map((s) => s.trim()).find(Boolean);
  if (first) return first;
  if (r.naechster_termin) return r.naechster_termin >= today ? `Termin am ${fmtDay(r.naechster_termin)}` : `Termin war am ${fmtDay(r.naechster_termin)}`;
  return "";
}

export async function listDeals(now = new Date()): Promise<Deal[]> {
  const s = await pipelineSettings();
  const today = todayISO(now);
  const { rows } = await db().query<Row>(
    `SELECT notion_id, kunde, phase, auftragswert::float8 AS auftragswert, ziel_wert::float8 AS ziel_wert, monatlich::float8 AS monatlich,
            laufzeit_monate, leistung, quelle, to_char(eingang, 'YYYY-MM-DD') AS eingang,
            to_char(naechster_termin, 'YYYY-MM-DD') AS naechster_termin, verantwortlich, todos, notion_url, snoozed_until,
            to_char(GREATEST(kontakt_am, (notion_edited_at AT TIME ZONE '${PROFIL.zeitzone}')::date, eingang), 'YYYY-MM-DD') AS kontakt
     FROM pipeline_deals`,
  );
  const order = (p: string) => {
    const i = (PHASES as readonly string[]).indexOf(p);
    return i < 0 ? PHASES.length : i;
  };
  return rows
    .map((r): Deal => {
      const tage = r.kontakt ? Math.max(0, daysBetween(r.kontakt, today)) : null;
      const limit = WON.includes(r.phase) ? s.tage * STALE_FACTOR_WON : s.tage;
      const terminKommt = !!r.naechster_termin && r.naechster_termin >= today;
      const snoozed = !!r.snoozed_until && r.snoozed_until > now;
      const liegt = !CLOSED.includes(r.phase) && !terminKommt && !snoozed && tage !== null && tage >= limit;
      const base = { auftragswert: r.auftragswert, zielWert: r.ziel_wert, monatlich: r.monatlich, laufzeitMonate: r.laufzeit_monate };
      return {
        id: r.notion_id,
        kunde: r.kunde,
        phase: r.phase || "Ohne Phase",
        ...base,
        zaehlt: countedValue(base),
        leistung: r.leistung,
        quelle: r.quelle,
        eingang: r.eingang,
        naechsterTermin: r.naechster_termin,
        verantwortlich: r.verantwortlich,
        naechsterSchritt: nextStep(r, today),
        url: r.notion_url,
        letzterKontakt: r.kontakt,
        tageSeitKontakt: tage,
        liegt,
        snoozedUntil: r.snoozed_until ? r.snoozed_until.toISOString() : null,
      };
    })
    .sort((a, b) => order(a.phase) - order(b.phase) || (b.tageSeitKontakt ?? 0) - (a.tageSeitKontakt ?? 0));
}

export type PipelineStats = {
  ziel: number;
  bis: string;
  gewonnen: number; // zählt zum Ziel
  imAngebot: number; // Angebote, noch offen
  laufendMonatlich: number; // Betreuungen ohne feste Laufzeit, nur zur Info
  offen: number; // Deals, die noch nicht gewonnen oder verloren sind
  liegen: number;
  tageBisStichtag: number;
};

// Zählt ein Deal ins Zieljahr? Ohne Eingang: ja (lieber sichtbar als verschluckt)
function inZeitraum(d: Deal, s: PipelineSettings): boolean {
  return !d.eingang || (d.eingang >= s.ab && d.eingang <= s.bis);
}

export async function pipelineStats(deals?: Deal[], now = new Date()): Promise<PipelineStats> {
  const s = await pipelineSettings();
  const list = deals ?? (await listDeals(now));
  const sum = (xs: Deal[]) => xs.reduce((a, d) => a + d.zaehlt, 0);
  const won = list.filter((d) => WON.includes(d.phase) && inZeitraum(d, s));
  return {
    ziel: s.ziel,
    bis: s.bis,
    gewonnen: sum(won),
    imAngebot: sum(list.filter((d) => OFFER.includes(d.phase))),
    laufendMonatlich: list
      .filter((d) => WON.includes(d.phase) && d.phase !== "Abgeschlossen" && d.monatlich && !d.laufzeitMonate)
      .reduce((a, d) => a + (d.monatlich ?? 0), 0),
    offen: list.filter((d) => !WON.includes(d.phase) && !CLOSED.includes(d.phase)).length,
    liegen: list.filter((d) => d.liegt).length,
    tageBisStichtag: Math.max(0, daysBetween(todayISO(now), s.bis)),
  };
}

export async function staleDealCount(): Promise<number> {
  return (await listDeals()).filter((d) => d.liegt).length;
}

// ---------- Nur im OS ändern ----------

export async function markContact(id: string, today = todayISO()): Promise<void> {
  await db().query("UPDATE pipeline_deals SET kontakt_am = $2, snoozed_until = NULL WHERE notion_id = $1", [id, today]);
}

export async function snoozeDeal(id: string, until: Date): Promise<void> {
  await db().query("UPDATE pipeline_deals SET snoozed_until = $2 WHERE notion_id = $1", [id, until]);
}

export async function saveDealRule(id: string, r: { zielWert: number | null; monatlich: number | null; laufzeitMonate: number | null }): Promise<void> {
  await db().query("UPDATE pipeline_deals SET ziel_wert = $2, monatlich = $3, laufzeit_monate = $4 WHERE notion_id = $1", [
    id,
    r.zielWert,
    r.monatlich,
    r.laufzeitMonate,
  ]);
}
