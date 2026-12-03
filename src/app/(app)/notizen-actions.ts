"use server";

import { hasSession } from "@/lib/auth";
import { addVaultNote, createTaskFor } from "@/lib/assistant-data";
import { claudeErrorText } from "@/lib/claude";
import { saveFathomSettings } from "@/lib/fathom";
import { isColor } from "@/lib/farben";
import {
  createFolder,
  createNote,
  deleteFolder,
  deleteNote,
  getNote,
  lockedCount,
  lockNote,
  noteMarkdown,
  unlockNote,
  setSuggestions,
  updateFolder,
  updateNote,
  type Note,
  type NotePatch,
} from "@/lib/notizen";
import { analyzeNote } from "@/lib/notiz-claude";
import { getSetting, setSetting } from "@/lib/settings";
import { isLockConfig, LOCK_SETTING, type LockConfig } from "@/lib/notiz-schloss-shared";

// Erwartbare Fehler kommen als Rückgabewert, nicht als Ausnahme (Next zeigt Ausnahmetexte in Produktion nicht an).
type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
const NOT_SIGNED_IN = { ok: false as const, error: "Nicht angemeldet" };
const validId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

export async function createNoteAction(input: { folderId: number | null; tags: string[] }): Promise<Result<number>> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  return { ok: true, data: await createNote({ folderId: validId(input.folderId) ? input.folderId : null, tags: input.tags }) };
}

export async function saveNoteAction(id: number, patch: NotePatch): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validId(id)) return { ok: false, error: "Notiz fehlt" };
  const clean: NotePatch = {};
  if (typeof patch.title === "string") clean.title = patch.title;
  if (typeof patch.body === "string") clean.body = patch.body;
  if (typeof patch.cipher === "string" && CIPHER.test(patch.cipher)) clean.cipher = patch.cipher;
  if (Array.isArray(patch.tags)) clean.tags = patch.tags.map(String);
  if ("folderId" in patch) clean.folderId = validId(patch.folderId) ? patch.folderId : null;
  if (typeof patch.pinned === "boolean") clean.pinned = patch.pinned;
  await updateNote(id, clean);
  return { ok: true };
}

export async function deleteNoteAction(id: number): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validId(id)) return { ok: false, error: "Notiz fehlt" };
  await deleteNote(id);
  return { ok: true };
}

export async function createFolderAction(name: string): Promise<Result<number>> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (typeof name !== "string" || !name.trim()) return { ok: false, error: "Gib dem Ordner einen Namen." };
  return { ok: true, data: await createFolder(name) };
}

export async function updateFolderAction(id: number, patch: { name?: string; color?: string | null }): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validId(id)) return { ok: false, error: "Ordner fehlt" };
  const clean: { name?: string; color?: string | null } = {};
  if (typeof patch.name === "string") clean.name = patch.name;
  if ("color" in patch) clean.color = isColor(patch.color) ? patch.color : null;
  await updateFolder(id, clean);
  return { ok: true };
}

export async function deleteFolderAction(id: number): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validId(id)) return { ok: false, error: "Ordner fehlt" };
  await deleteFolder(id);
  return { ok: true };
}

export async function analyzeNoteAction(id: number): Promise<Result<Note>> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validId(id)) return { ok: false, error: "Notiz fehlt" };
  try {
    await analyzeNote(id);
  } catch (err) {
    console.error("Notiz-Auswertung:", err);
    const text = err instanceof Error && /zu wenig|nicht gefunden/.test(err.message) ? err.message : claudeErrorText(err);
    return { ok: false, error: text };
  }
  const n = await getNote(id);
  return n ? { ok: true, data: n } : { ok: false, error: "Notiz nicht gefunden" };
}

// Vorschlag aufs Board (Inbox) übernehmen oder verwerfen
export async function suggestionAction(id: number, index: number, decision: "uebernehmen" | "verwerfen"): Promise<Result<Note>> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  const n = await getNote(id);
  if (!n) return { ok: false, error: "Notiz nicht gefunden" };
  const s = n.suggestions[index];
  if (!s) return { ok: false, error: "Vorschlag nicht gefunden" };
  if (decision === "verwerfen") {
    s.verworfen = true;
  } else if (!s.taskId) {
    const notes = [s.notiz, `Aus der Notiz „${n.title || "Ohne Titel"}“: /notizen?n=${n.id}`].filter(Boolean).join("\n\n");
    const t = await createTaskFor({ title: s.titel, notes }, "notiz");
    s.taskId = t.id;
    s.verworfen = false;
  }
  await setSuggestions(id, n.suggestions);
  return { ok: true, data: n };
}

// Kopie ins Vault: landet über den Mac-Hook in „01 Inbox“
export async function noteToVaultAction(id: number): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  const n = await getNote(id, { ohneGesperrte: true });
  if (!n) return { ok: false, error: "Gesperrte Notizen gehen nicht ins Vault." };
  await addVaultNote(n.title || "Notiz", noteMarkdown(n), "notiz");
  return { ok: true };
}

export async function saveFathomAction(input: { secret?: string; allow?: string; block?: string; removeSecret?: boolean }): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  const secret = typeof input.secret === "string" ? input.secret.trim() : "";
  if (secret && !/^whsec_[A-Za-z0-9+/=]{16,}$/.test(secret)) {
    return { ok: false, error: "Das sieht nicht nach einem Fathom-Webhook-Secret aus (beginnt mit whsec_)." };
  }
  const split = (s: unknown) => (typeof s === "string" ? s.split(/[,\n]/).map((w) => w.trim()).filter(Boolean) : undefined);
  await saveFathomSettings({ secret: secret || undefined, allow: split(input.allow), block: split(input.block), removeSecret: input.removeSecret === true });
  return { ok: true };
}

// Gesperrte Notizen. Der Server bekommt nur verschlüsselten Inhalt und die verpackten Schlüssel (ohne Passwort
// oder Touch ID wertlos). Ver- und Entschlüsseln passiert im Browser, siehe src/lib/notiz-schloss.ts.
const CIPHER = /^n1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export async function lockNoteAction(id: number, cipher: string): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validId(id)) return { ok: false, error: "Notiz fehlt" };
  if (typeof cipher !== "string" || !CIPHER.test(cipher)) return { ok: false, error: "Verschlüsselung fehlgeschlagen, nichts geändert." };
  if (!(await getSetting<LockConfig | null>(LOCK_SETTING, null))) return { ok: false, error: "Erst ein Passwort für gesperrte Notizen festlegen." };
  const done = await lockNote(id, cipher);
  return done ? { ok: true } : { ok: false, error: "Meeting-Notizen von Fathom lassen sich nicht sperren." };
}

export async function unlockNoteAction(id: number, body: string, summary: string | null): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validId(id) || typeof body !== "string") return { ok: false, error: "Notiz fehlt" };
  await unlockNote(id, body, typeof summary === "string" ? summary : null);
  return { ok: true };
}

// Schlüssel-Einstellungen speichern (Passwort festlegen oder ändern, Touch ID hinzufügen oder entfernen).
// Ein neuer Schlüssel (andere keyId) geht nur, solange keine Notiz gesperrt ist, sonst wären sie für immer verloren.
export async function saveLockConfigAction(config: LockConfig): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!isLockConfig(config)) return { ok: false, error: "Ungültige Schlüsseldaten, nichts gespeichert." };
  const old = await getSetting<LockConfig | null>(LOCK_SETTING, null);
  if (old && old.keyId !== config.keyId && (await lockedCount()) > 0) {
    return { ok: false, error: "Es gibt schon gesperrte Notizen mit dem bisherigen Schlüssel. Erst entsperren, dann neu einrichten." };
  }
  await setSetting(LOCK_SETTING, config);
  return { ok: true };
}
