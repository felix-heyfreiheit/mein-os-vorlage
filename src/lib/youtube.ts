import "server-only";
import { db } from "./db";
import { todayISO } from "./format";
import { getSetting, setSetting } from "./settings";
import { deepLink } from "./claude-sessions";
import { DEFAULT_GOAL, isPhase, PHASE_KEYS, wordCount, type Phase, type Video, type VideoRef, type VideoStats, type YoutubeGoal } from "./youtube-shared";

// YouTube-Studio (Karte 24). Videos sind ein eigener Typ (Tabelle videos), Aufgaben hängen per tasks.video_id daran.

const VIDEO_SELECT = `
  SELECT v.id, v.nummer, v.arbeitstitel, v.titel, v.phase, v.position,
         to_char(v.geplant, 'YYYY-MM-DD') AS geplant, to_char(v.veroeffentlicht, 'YYYY-MM-DD') AS veroeffentlicht,
         v.youtube_id, v.laenge, v.thema, v.notizen, v.vault_pfad, v.stats, v.stats_at, v.skript_at, v.updated_at,
         v.skript,
         (SELECT count(*)::int FROM tasks t JOIN board_columns c ON c.id = t.column_id
           WHERE t.video_id = v.id AND c.role IS DISTINCT FROM 'done') AS offen,
         EXISTS (SELECT 1 FROM tasks t JOIN board_columns c ON c.id = t.column_id
           WHERE t.video_id = v.id AND c.role = 'claude')
         OR EXISTS (SELECT 1 FROM claude_sessions s JOIN tasks t ON t.id = s.task_id
           WHERE t.video_id = v.id AND s.status = 'laeuft' AND s.last_event_at > now() - interval '3 hours') AS claude_aktiv
  FROM videos v`;

type VideoRow = {
  id: number;
  nummer: number | null;
  arbeitstitel: string;
  titel: string;
  phase: Phase;
  position: number;
  geplant: string | null;
  veroeffentlicht: string | null;
  youtube_id: string;
  laenge: string;
  thema: string;
  notizen: string;
  vault_pfad: string;
  stats: VideoStats | null;
  stats_at: Date | null;
  skript_at: Date | null;
  updated_at: Date;
  skript: string;
  offen: number;
  claude_aktiv: boolean;
};

function mapVideo(r: VideoRow): Video {
  return {
    id: r.id,
    nummer: r.nummer,
    arbeitstitel: r.arbeitstitel,
    titel: r.titel,
    phase: r.phase,
    position: Number(r.position),
    geplant: r.geplant,
    veroeffentlicht: r.veroeffentlicht,
    youtubeId: r.youtube_id,
    laenge: r.laenge,
    thema: r.thema,
    notizen: r.notizen,
    vaultPfad: r.vault_pfad,
    stats: r.stats,
    statsAt: r.stats_at ? r.stats_at.toISOString() : null,
    skriptAt: r.skript_at ? r.skript_at.toISOString() : null,
    skriptWoerter: wordCount(r.skript ?? ""),
    offeneAufgaben: r.offen,
    claudeAktiv: r.claude_aktiv,
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function listVideos(): Promise<Video[]> {
  const { rows } = await db().query<VideoRow>(`${VIDEO_SELECT} ORDER BY v.nummer NULLS LAST, v.position, v.id`);
  return rows.map(mapVideo);
}

export async function getVideo(id: number): Promise<(Video & { skript: string }) | null> {
  const { rows } = await db().query<VideoRow>(`${VIDEO_SELECT} WHERE v.id = $1`, [id]);
  return rows[0] ? { ...mapVideo(rows[0]), skript: rows[0].skript } : null;
}

export async function videoRefs(): Promise<VideoRef[]> {
  const { rows } = await db().query(
    "SELECT id, nummer, titel, arbeitstitel FROM videos ORDER BY nummer DESC NULLS FIRST, id DESC",
  );
  return rows.map((r) => {
    const name = r.titel || r.arbeitstitel || "Ohne Titel";
    return { id: r.id, label: r.nummer != null ? `${String(r.nummer).padStart(2, "0")} · ${name}` : name };
  });
}

// ---------- Ändern ----------

export type VideoPatch = Partial<{
  nummer: number | null;
  arbeitstitel: string;
  titel: string;
  phase: Phase;
  position: number;
  geplant: string | null;
  veroeffentlicht: string | null;
  youtubeId: string;
  laenge: string;
  thema: string;
  notizen: string;
  skript: string;
  vaultPfad: string;
}>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

// Aus einem Link oder einer ID die elfstellige YouTube-ID holen
export function parseYoutubeId(v: string): string | null {
  const s = v.trim();
  if (!s) return "";
  if (YT_ID.test(s)) return s;
  const m = s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

// Prüft und übersetzt eine Änderung in SQL. Wirft Fehler mit lesbarem Text.
export function videoPatchSql(p: VideoPatch): { sets: string[]; values: unknown[] } {
  const sets: string[] = [];
  const values: unknown[] = [];
  const add = (col: string, v: unknown) => {
    values.push(v);
    sets.push(`${col} = $${values.length}`);
  };
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const date = (v: unknown, field: string) => {
    if (v === null || v === undefined || v === "") return null;
    if (typeof v !== "string" || !DATE.test(v)) throw new Error(`${field}: Datum als JJJJ-MM-TT`);
    return v;
  };
  if ("nummer" in p) {
    const n = p.nummer === null || (p.nummer as unknown) === "" ? null : Number(p.nummer);
    if (n !== null && !(Number.isInteger(n) && n >= 0 && n < 10000)) throw new Error("Nummer: ganze Zahl");
    add("nummer", n);
  }
  if ("arbeitstitel" in p) add("arbeitstitel", text(p.arbeitstitel, 300));
  if ("titel" in p) add("titel", text(p.titel, 300));
  if ("phase" in p) {
    if (!isPhase(p.phase)) throw new Error("Unbekannte Phase");
    add("phase", p.phase);
  }
  if ("position" in p) {
    const n = Number(p.position);
    if (!Number.isFinite(n)) throw new Error("Position ungültig");
    add("position", n);
  }
  if ("geplant" in p) add("geplant", date(p.geplant, "Geplant"));
  if ("veroeffentlicht" in p) add("veroeffentlicht", date(p.veroeffentlicht, "Veröffentlicht"));
  if ("youtubeId" in p) {
    const id = parseYoutubeId(String(p.youtubeId ?? ""));
    if (id === null) throw new Error("YouTube-ID: elf Zeichen oder ein YouTube-Link");
    add("youtube_id", id);
  }
  if ("laenge" in p) add("laenge", text(p.laenge, 20));
  if ("thema" in p) add("thema", text(p.thema, 1000));
  if ("notizen" in p) add("notizen", typeof p.notizen === "string" ? p.notizen.slice(0, 50000) : "");
  if ("skript" in p) {
    add("skript", typeof p.skript === "string" ? p.skript.slice(0, 200000) : "");
    sets.push("skript_at = now()");
  }
  if ("vaultPfad" in p) add("vault_pfad", text(p.vaultPfad, 300));
  return { sets, values };
}

function friendly(err: unknown): never {
  const e = err as { code?: string; constraint?: string };
  if (e?.code === "23505" && e.constraint === "videos_youtube_id") throw new Error("Diese YouTube-ID gehört schon zu einem anderen Video");
  throw err;
}

export async function updateVideo(id: number, patch: VideoPatch): Promise<void> {
  const { sets, values } = videoPatchSql(patch);
  // Wechselt ein Video nach Live, ohne Datum: heute als veröffentlicht eintragen
  if (patch.phase === "live" && !("veroeffentlicht" in patch)) {
    values.push(todayISO());
    sets.push(`veroeffentlicht = COALESCE(veroeffentlicht, $${values.length}::date)`);
  }
  if (!sets.length) return;
  values.push(id);
  await db()
    .query(`UPDATE videos SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length}`, values)
    .catch(friendly);
}

export async function createVideo(patch: VideoPatch): Promise<number> {
  const phase = patch.phase && isPhase(patch.phase) ? patch.phase : "idee";
  const { rows } = await db().query(
    `INSERT INTO videos (phase, position) VALUES ($1, COALESCE((SELECT min(position) FROM videos WHERE phase = $1), 1) - 1) RETURNING id`,
    [phase],
  );
  const id = rows[0].id as number;
  const rest = { ...patch };
  delete rest.phase;
  await updateVideo(id, rest);
  return id;
}

export async function deleteVideo(id: number): Promise<void> {
  await db().query("DELETE FROM videos WHERE id = $1", [id]);
}

// ---------- Aufgaben und Sessions zum Video ----------

export type VideoTask = { id: number; title: string; column: string; role: string | null; done: boolean; sessionUrl: string; stand: string };
export type VideoSession = { title: string; status: string; link: string; lastEventAt: string; taskId: number | null };

export async function videoTasks(id: number): Promise<VideoTask[]> {
  const { rows } = await db().query(
    `SELECT t.id, t.title, c.name AS col, c.role, t.session_url, t.stand
     FROM tasks t JOIN board_columns c ON c.id = t.column_id
     WHERE t.video_id = $1 ORDER BY (c.role = 'done') NULLS FIRST, c.position, t.position`,
    [id],
  );
  return rows.map((r) => ({ id: r.id, title: r.title, column: r.col, role: r.role, done: r.role === "done", sessionUrl: r.session_url, stand: r.stand }));
}

export async function videoSessions(id: number): Promise<VideoSession[]> {
  const { rows } = await db().query(
    `SELECT s.title, s.status, s.local_session_id, s.last_event_at, s.task_id
     FROM claude_sessions s JOIN tasks t ON t.id = s.task_id
     WHERE t.video_id = $1 AND s.status <> 'bereit' ORDER BY s.last_event_at DESC LIMIT 20`,
    [id],
  );
  return rows.map((r) => ({
    title: r.title,
    status: r.status,
    link: deepLink(r.local_session_id),
    lastEventAt: (r.last_event_at as Date).toISOString(),
    taskId: r.task_id,
  }));
}

// ---------- Ziel und Rhythmus ----------

export async function youtubeGoal(): Promise<YoutubeGoal> {
  const g = await getSetting<Partial<YoutubeGoal>>("youtube_ziel", {});
  return { ...DEFAULT_GOAL, ...g };
}

export async function saveYoutubeGoal(g: YoutubeGoal): Promise<void> {
  await setSetting("youtube_ziel", g);
}

// ---------- Zahlen aus dem YouTube-Sammler ----------
// Eingabe: die Ausgabe von `youtube-sammler.py export` (JSON), unverändert. Siehe deploy/mein-os-youtube-export.sh.

type ExportVideo = {
  video_id: string;
  titel?: string;
  veroeffentlicht?: string;
  laenge_s?: number | null;
  taeglich?: { aufrufe?: number; minuten?: number; dauer_s?: number; anteil?: number; abos_plus?: number; abos_minus?: number }[];
  reach?: { impressionen?: number; klicks?: number }[];
  zaehler?: { zeitpunkt?: string; aufrufe?: number; likes?: number; kommentare?: number }[];
  bindung?: { position?: number; zuschauer_anteil?: number }[];
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function summarize(v: ExportVideo, stand: string): VideoStats {
  const tage = Array.isArray(v.taeglich) ? v.taeglich : [];
  const views = tage.reduce((s, t) => s + num(t.aufrufe), 0);
  const weighted = (k: "anteil" | "dauer_s") =>
    views > 0 ? tage.reduce((s, t) => s + num(t[k]) * num(t.aufrufe), 0) / views : null;
  const reach = Array.isArray(v.reach) ? v.reach : [];
  const imp = reach.reduce((s, r) => s + num(r.impressionen), 0);
  const klicks = reach.reduce((s, r) => s + num(r.klicks), 0);
  const zaehler = Array.isArray(v.zaehler) ? v.zaehler : [];
  const last = zaehler[zaehler.length - 1];
  // Bindungskurve auf höchstens 50 Punkte verdichten
  const kurve = (Array.isArray(v.bindung) ? v.bindung : []).map((b) => num(b.zuschauer_anteil));
  const step = Math.max(1, Math.ceil(kurve.length / 50));
  const bindung = kurve.filter((_, i) => i % step === 0).map((x) => Math.round(x * 1000) / 1000);
  return {
    aufrufe: last ? num(last.aufrufe) : views || null,
    likes: last ? num(last.likes) : null,
    kommentare: last ? num(last.kommentare) : null,
    impressionen: imp || null,
    // Der Sammler speichert Klicks als Impressionen mal Klickrate (Anteil), siehe youtube-sammler.py
    klickrate: imp > 0 ? Math.round((klicks / imp) * 1000) / 10 : null,
    anteil: weighted("anteil") != null ? Math.round(weighted("anteil")! * 10) / 10 : null,
    dauerS: weighted("dauer_s") != null ? Math.round(weighted("dauer_s")!) : null,
    abos: tage.length ? tage.reduce((s, t) => s + num(t.abos_plus) - num(t.abos_minus), 0) : null,
    bindung,
    stand,
  };
}

function laengeText(s: number | null | undefined): string {
  if (!s || s <= 0) return "";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

// Speichert die Zahlen. Veröffentlichte Videos, die im OS fehlen, kommen als „Live“ dazu.
export async function importStats(data: unknown): Promise<{ aktualisiert: number; neu: number }> {
  const d = data as { stand?: string; videos?: ExportVideo[] } | null;
  if (!d || !Array.isArray(d.videos)) throw new Error("Erwartet die Ausgabe von youtube-sammler.py export");
  const stand = typeof d.stand === "string" ? d.stand : new Date().toISOString();
  let aktualisiert = 0;
  let neu = 0;
  for (const v of d.videos) {
    if (typeof v?.video_id !== "string" || !YT_ID.test(v.video_id)) continue;
    const stats = summarize(v, stand);
    const r = await db().query("UPDATE videos SET stats = $2, stats_at = now() WHERE youtube_id = $1", [v.video_id, JSON.stringify(stats)]);
    if (r.rowCount) {
      aktualisiert++;
      continue;
    }
    const day = typeof v.veroeffentlicht === "string" && DATE.test(v.veroeffentlicht.slice(0, 10)) ? v.veroeffentlicht.slice(0, 10) : null;
    await db().query(
      `INSERT INTO videos (titel, phase, youtube_id, veroeffentlicht, laenge, stats, stats_at)
       VALUES ($1, 'live', $2, $3::date, $4, $5, now()) ON CONFLICT DO NOTHING`,
      [String(v.titel ?? "").slice(0, 300), v.video_id, day, laengeText(v.laenge_s), JSON.stringify(stats)],
    );
    neu++;
  }
  await setSetting("youtube_stats_state", { at: new Date().toISOString(), stand, aktualisiert, neu });
  return { aktualisiert, neu };
}

export async function statsState(): Promise<{ at: string; stand: string } | null> {
  return getSetting<{ at: string; stand: string } | null>("youtube_stats_state", null);
}

// ---------- Startbestand aus dem Vault (mein-os video import) ----------
// Abgleich über youtube_id, sonst über die Nummer. Felder, die im Vault leer sind, überschreiben nichts.
// Das Skript kommt nur, wenn das Video im OS noch keins hat.

export type VaultVideo = {
  nummer?: number | null;
  status?: string;
  titel?: string;
  arbeitstitel?: string;
  youtube_id?: string;
  veroeffentlicht?: string;
  laenge?: string;
  thema?: string;
  vault_pfad?: string;
  skript?: string;
  skript_status?: string;
  naechster_schritt?: number | null; // erster offener Schritt der Checkliste „Produktion“, 99 = alles erledigt
};

// Phase aus dem Vault: zuerst die Checkliste „Produktion“ der Übersichtsseite (Schritte 1 bis 15 aus dem Skill
// youtube-produktion), sonst Status der Seite (idee, in-arbeit, veroeffentlicht) und der Skript-Datei
export function vaultPhase(v: VaultVideo): Phase {
  const n = v.naechster_schritt;
  if (typeof n === "number" && n >= 1) {
    if (n === 1) return v.status === "in-arbeit" ? "konzept" : "idee";
    if (n <= 3) return "skript";
    if (n === 4) return "dreh";
    if (n <= 6) return "schnitt";
    if (n === 7) return "verpackung";
    if (n <= 9) return "upload";
    if (n === 10) return "live";
    return "nachbereitung";
  }
  if (v.status === "veroeffentlicht" || v.youtube_id) return "live";
  const s = (v.skript_status ?? "").toLowerCase();
  if (s === "gedreht") return "schnitt";
  if (s === "drehbereit" || s === "drehplan" || s === "final") return "dreh";
  if (v.status === "in-arbeit") return v.skript ? "skript" : "konzept";
  return "idee";
}

export async function importVault(list: VaultVideo[]): Promise<{ neu: number; aktualisiert: number }> {
  let neu = 0;
  let aktualisiert = 0;
  for (const v of list.slice(0, 500)) {
    const ytId = typeof v.youtube_id === "string" ? parseYoutubeId(v.youtube_id) ?? "" : "";
    const nummer = Number.isInteger(v.nummer) ? (v.nummer as number) : null;
    let id: number | null = null;
    if (ytId) id = (await db().query("SELECT id FROM videos WHERE youtube_id = $1", [ytId])).rows[0]?.id ?? null;
    if (!id && nummer != null) id = (await db().query("SELECT id FROM videos WHERE nummer = $1 ORDER BY id LIMIT 1", [nummer])).rows[0]?.id ?? null;
    const patch: VideoPatch = {};
    if (nummer != null) patch.nummer = nummer;
    if (v.titel) patch.titel = v.titel;
    if (v.arbeitstitel) patch.arbeitstitel = v.arbeitstitel;
    if (ytId) patch.youtubeId = ytId;
    if (v.veroeffentlicht && DATE.test(v.veroeffentlicht)) patch.veroeffentlicht = v.veroeffentlicht;
    if (v.laenge) patch.laenge = v.laenge;
    if (v.thema) patch.thema = v.thema;
    if (v.vault_pfad) patch.vaultPfad = v.vault_pfad;
    if (id) {
      const cur = (await db().query("SELECT skript, phase FROM videos WHERE id = $1", [id])).rows[0];
      if (v.skript && !cur.skript) patch.skript = v.skript;
      // Phase nur nach vorn schieben, nie zurück (du kannst im OS weiter sein als das Vault)
      const ph = vaultPhase(v);
      if (PHASE_KEYS.indexOf(ph) > PHASE_KEYS.indexOf(cur.phase)) patch.phase = ph;
      await updateVideo(id, patch);
      aktualisiert++;
    } else {
      if (v.skript) patch.skript = v.skript;
      patch.phase = vaultPhase(v);
      await createVideo(patch);
      neu++;
    }
  }
  return { neu, aktualisiert };
}

// Für Claude-Sessions (mein-os video): Video über Nummer, ID oder YouTube-ID finden
export async function findVideo(ref: string): Promise<number | null> {
  const s = ref.trim().replace(/^#/, "");
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    const byNr = await db().query("SELECT id FROM videos WHERE nummer = $1 ORDER BY id LIMIT 1", [n]);
    if (byNr.rows[0]) return byNr.rows[0].id;
  }
  if (/^id:\d+$/.test(s)) {
    const byId = await db().query("SELECT id FROM videos WHERE id = $1", [Number(s.slice(3))]);
    return byId.rows[0]?.id ?? null;
  }
  const yt = parseYoutubeId(s);
  if (yt) {
    const r = await db().query("SELECT id FROM videos WHERE youtube_id = $1", [yt]);
    return r.rows[0]?.id ?? null;
  }
  return null;
}
