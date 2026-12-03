"use server";

import { hasSession } from "@/lib/auth";
import { isColor } from "@/lib/farben";
import { todayISO } from "@/lib/format";
import {
  addThoughtCipher,
  createJournalArea,
  deleteEntry,
  deleteThought,
  finishEntry,
  finishReflection,
  legacyJournal,
  saveEntryCipher,
  saveJournalPrefs,
  saveReflectionCipher,
  storeMigrated,
  updateJournalArea,
  type JournalArea,
} from "@/lib/journal";
import { isCipher, isDay, type LegacyJournal, type MigratedJournal, type VaultEntry, type VaultThought } from "@/lib/journal-shared";
import { currentWeek } from "@/lib/rueckblick";
import { weekStart } from "@/lib/zeit";
import { JOURNAL_ICONS } from "@/components/journal/icons";

// Journal im Tresor: der Browser schickt nur Geheimtexte. Der Server prüft Form und Sitzung, lesen kann er nichts.
// Erwartbare Fehler als Rückgabewert (Next zeigt Ausnahmetexte in Produktion nicht an)
type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
const NOT_SIGNED_IN = { ok: false as const, error: "Nicht angemeldet" };
const NO_CIPHER = { ok: false as const, error: "Nicht verschlüsselt, nichts gespeichert." };
const validId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;
// Einträge gibt es für heute und frühere Tage, nicht für die Zukunft
const validDay = (v: unknown): v is string => isDay(v) && v <= todayISO();
// Reflexion gibt es für die laufende und frühere Wochen, immer am Montag festgemacht
const validWeek = (v: unknown): v is string => isDay(v) && weekStart(v) === v && v <= currentWeek();

export async function saveCheckin(day: string, cipher: string): Promise<Result<VaultEntry>> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validDay(day)) return { ok: false, error: "Ungültiger Tag" };
  if (!isCipher(cipher)) return NO_CIPHER;
  return { ok: true, data: await saveEntryCipher(day, cipher) };
}

export async function finishCheckin(day: string): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validDay(day)) return { ok: false, error: "Ungültiger Tag" };
  await finishEntry(day);
  return { ok: true };
}

export async function deleteCheckin(day: string): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!isDay(day)) return { ok: false, error: "Ungültiger Tag" };
  await deleteEntry(day);
  return { ok: true };
}

export async function addThoughtAction(cipher: string): Promise<Result<VaultThought>> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!isCipher(cipher)) return NO_CIPHER;
  return { ok: true, data: await addThoughtCipher(cipher) };
}

export async function deleteThoughtAction(id: number): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validId(id)) return { ok: false, error: "Gedanke fehlt" };
  await deleteThought(id);
  return { ok: true };
}

// Wochenreflexion: die ganze Reflexion als ein Geheimtext (auch offline über die Warteschlange)
export async function saveReflectionAction(week: string, cipher: string): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validWeek(week)) return { ok: false, error: "Ungültige Woche" };
  if (!isCipher(cipher)) return NO_CIPHER;
  await saveReflectionCipher(week, cipher);
  return { ok: true };
}

export async function finishReflectionAction(week: string, done: boolean): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validWeek(week)) return { ok: false, error: "Ungültige Woche" };
  await finishReflection(week, !!done);
  return { ok: true };
}

// Umzug in den Tresor: alte Einträge einmal entschlüsselt an den Browser (nur mit Sitzung, nie in die Seite selbst),
// der Browser verschlüsselt sie mit dem Tresor-Schlüssel und schickt die Geheimtexte zurück.
export async function loadLegacyJournal(): Promise<Result<LegacyJournal>> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  return { ok: true, data: await legacyJournal() };
}

export async function storeMigratedJournal(m: MigratedJournal): Promise<Result<number>> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  const ok =
    m &&
    Array.isArray(m.entries) &&
    Array.isArray(m.thoughts) &&
    Array.isArray(m.reflections) &&
    m.entries.every((x) => isDay(x?.day) && isCipher(x.cipher)) &&
    m.thoughts.every((x) => validId(x?.id) && isCipher(x.cipher)) &&
    m.reflections.every((x) => isDay(x?.weekStart) && isCipher(x.cipher));
  if (!ok) return { ok: false, error: "Ungültige Daten, nichts umgezogen." };
  return { ok: true, data: await storeMigrated(m) };
}

export async function createAreaAction(input: { name: string; icon: string; color: string | null }): Promise<Result<JournalArea>> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 40) return { ok: false, error: "Name mit 1 bis 40 Zeichen" };
  const icon = JOURNAL_ICONS.includes(input.icon) ? input.icon : "stern";
  const color = isColor(input.color) ? input.color : null;
  return { ok: true, data: await createJournalArea({ name, icon, color }) };
}

export async function updateAreaAction(id: number, patch: { name?: string; icon?: string; color?: string | null; hidden?: boolean }): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  if (!validId(id)) return { ok: false, error: "Bereich fehlt" };
  const clean: typeof patch = {};
  if (typeof patch.name === "string") {
    if (!patch.name.trim() || patch.name.trim().length > 40) return { ok: false, error: "Name mit 1 bis 40 Zeichen" };
    clean.name = patch.name;
  }
  if (typeof patch.icon === "string" && JOURNAL_ICONS.includes(patch.icon)) clean.icon = patch.icon;
  if (patch.color === null || isColor(patch.color)) clean.color = patch.color;
  if (typeof patch.hidden === "boolean") clean.hidden = patch.hidden;
  try {
    await updateJournalArea(id, clean);
  } catch {
    return { ok: false, error: "Diesen Namen gibt es schon." };
  }
  return { ok: true };
}

export async function saveJournalSettings(input: { pushCheckin: boolean }): Promise<Result> {
  if (!(await hasSession())) return NOT_SIGNED_IN;
  await saveJournalPrefs({ pushCheckin: !!input.pushCheckin });
  return { ok: true };
}
