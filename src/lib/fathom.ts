import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { seal, unseal } from "./crypto";
import { db } from "./db";
import { MEETING_TAG } from "./notiz-blocks";
import { folderIdByName, type MeetingInfo } from "./notizen";
import { getSetting, setSetting } from "./settings";

// Fathom schickt nach jedem Meeting einen Webhook (Ereignis „New meeting content ready“) an /api/fathom/webhook.
// Doku: https://developers.fathom.ai/webhooks. Signatur wie bei Svix: HMAC-SHA256 über „id.timestamp.body“,
// Schlüssel ist der Base64-Teil nach „whsec_“, Header webhook-id, webhook-timestamp, webhook-signature („v1,<base64>“, mehrere mit Leerzeichen).
//
// Teilnehmerdaten: Ins OS kommt nur, was du freigibst. Ein Meeting wird nur übernommen, wenn sein Titel ein
// Stichwort aus „allow“ enthält und keines aus „block“. Leere Freigabeliste heißt: nichts wird übernommen.

export type FathomSettings = { secret: string | null; hint: string | null; allow: string[]; block: string[] };
export type FathomState = { lastAt: string | null; lastResult: "übernommen" | "übersprungen" | "abgelehnt" | null; imported: number; skipped: number };

export const DEFAULT_BLOCK = ["Privat", "Vertraulich", "Coaching", "Bewerbung"];

export async function fathomSettings(): Promise<FathomSettings> {
  const s = await getSetting<Partial<FathomSettings> | null>("fathom", null);
  return { secret: s?.secret ?? null, hint: s?.hint ?? null, allow: s?.allow ?? [], block: s?.block ?? DEFAULT_BLOCK };
}

export async function fathomState(): Promise<FathomState> {
  return getSetting<FathomState>("fathom_state", { lastAt: null, lastResult: null, imported: 0, skipped: 0 });
}

async function bumpState(result: NonNullable<FathomState["lastResult"]>) {
  const s = await fathomState();
  await setSetting("fathom_state", {
    lastAt: new Date().toISOString(),
    lastResult: result,
    imported: s.imported + (result === "übernommen" ? 1 : 0),
    skipped: s.skipped + (result === "übersprungen" ? 1 : 0),
  });
}

const words = (list: unknown) =>
  Array.isArray(list)
    ? [...new Set(list.map((w) => String(w ?? "").trim().slice(0, 60)).filter(Boolean))].slice(0, 40)
    : [];

export async function saveFathomSettings(input: { secret?: string; allow?: unknown; block?: unknown; removeSecret?: boolean }): Promise<void> {
  const cur = await fathomSettings();
  const next: FathomSettings = { ...cur };
  if (input.removeSecret) {
    next.secret = null;
    next.hint = null;
  } else if (input.secret) {
    next.secret = seal(input.secret);
    next.hint = `…${input.secret.slice(-4)}`;
  }
  if (input.allow !== undefined) next.allow = words(input.allow);
  if (input.block !== undefined) next.block = words(input.block);
  await setSetting("fathom", next);
}

export function verifySignature(secret: string, headers: Headers, body: string, now = Date.now()): boolean {
  const id = headers.get("webhook-id");
  const ts = headers.get("webhook-timestamp");
  const sigs = headers.get("webhook-signature");
  if (!id || !ts || !sigs) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > 5 * 60) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest();
  return sigs.split(" ").some((s) => {
    const given = Buffer.from(s.replace(/^v\d+,/, ""), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export function titleAllowed(title: string, s: Pick<FathomSettings, "allow" | "block">): boolean {
  const t = title.toLowerCase();
  if (s.block.some((w) => t.includes(w.toLowerCase()))) return false;
  return s.allow.some((w) => w === "*" || t.includes(w.toLowerCase()));
}

// Ausschnitt aus dem Fathom-Meeting (siehe OpenAPI „Meeting“)
type FathomMeeting = {
  title?: string;
  meeting_title?: string | null;
  url?: string;
  share_url?: string;
  recording_id?: number;
  scheduled_start_time?: string;
  recording_start_time?: string;
  recording_end_time?: string;
  calendar_invitees?: { name?: string | null; email?: string | null; is_external?: boolean }[];
  transcript?: { speaker?: { display_name?: string }; text?: string; timestamp?: string }[] | null;
  default_summary?: { markdown_formatted?: string | null } | null;
  action_items?: { description?: string; assignee?: { name?: string | null } }[] | null;
};

export function transcriptText(items: FathomMeeting["transcript"]): string {
  if (!Array.isArray(items)) return "";
  return items
    .map((i) => `[${i.timestamp ?? ""}] ${i.speaker?.display_name ?? "Unbekannt"}: ${String(i.text ?? "").trim()}`)
    .join("\n");
}

const berlinDate = (iso?: string) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Berlin" }).format(d);
};

// Speichert ein Meeting als Notiz. Gibt die ID zurück oder null, wenn der Filter es nicht durchlässt.
export async function importMeeting(m: FathomMeeting, settings: FathomSettings): Promise<number | null> {
  const title = String(m.meeting_title || m.title || "").trim();
  if (!title || !titleAllowed(title, settings)) {
    await bumpState("übersprungen");
    return null;
  }
  const meeting: MeetingInfo = {
    url: m.url,
    shareUrl: m.share_url,
    start: berlinDate(m.recording_start_time || m.scheduled_start_time),
    end: berlinDate(m.recording_end_time),
    invitees: (m.calendar_invitees ?? []).map((i) => ({ name: String(i.name || i.email || "Gast"), extern: !!i.is_external })),
    fathomSummary: m.default_summary?.markdown_formatted ?? null,
  };
  // Ohne Claude-Auswertung dienen Fathoms Aufgaben als Vorschläge
  const suggestions = (m.action_items ?? [])
    .filter((a) => a.description?.trim())
    .slice(0, 15)
    .map((a) => ({ titel: a.description!.trim().slice(0, 300), notiz: a.assignee?.name ? `Laut Fathom: ${a.assignee.name}` : "", taskId: null, verworfen: false }));
  const folderId = await folderIdByName("Meetings");
  const externalId = `fathom:${m.recording_id ?? m.url ?? title}`;
  const { rows } = await db().query(
    `INSERT INTO notes (folder_id, title, tags, kind, source, external_id, meeting, transcript, summary, suggestions)
     VALUES ($1, $2, $3, 'meeting', 'fathom', $4, $5, $6, $7, $8)
     ON CONFLICT (external_id) DO UPDATE SET meeting = EXCLUDED.meeting, transcript = EXCLUDED.transcript, updated_at = now()
     RETURNING id`,
    [
      folderId,
      title.slice(0, 300),
      [MEETING_TAG],
      externalId,
      JSON.stringify(meeting),
      transcriptText(m.transcript) || null,
      meeting.fathomSummary,
      JSON.stringify(suggestions),
    ],
  );
  await bumpState("übernommen");
  return rows[0].id;
}

export async function rejected(): Promise<void> {
  await bumpState("abgelehnt");
}

export function unsealSecret(s: FathomSettings): string | null {
  if (!s.secret) return null;
  try {
    return unseal(s.secret);
  } catch {
    return null;
  }
}
