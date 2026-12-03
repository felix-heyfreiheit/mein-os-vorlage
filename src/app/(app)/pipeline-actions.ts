"use server";

import { hasSession } from "@/lib/auth";
import {
  markContact,
  notionErrorText,
  removeNotionKey,
  saveDealRule,
  saveNotionKey,
  savePipelineSettings,
  snoozeDeal,
  syncPipeline,
  type PipelineSettings,
} from "@/lib/pipeline";
import { nextWindow } from "@/lib/scheduler";

// Pipeline: Notion bleibt die Quelle. Hier ändern sich nur Dinge, die es nur im OS gibt.
// Erwartbare Fehler als Rückgabewert (Next zeigt Ausnahmetexte in Produktion nicht an).
type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

const ID = /^[0-9a-f-]{32,36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function money(v: unknown): number | null | undefined {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : undefined;
}

export async function saveNotionKeyAction(key: string): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const k = typeof key === "string" ? key.trim() : "";
  if (!/^(ntn_|secret_)/.test(k) || k.length < 30) return fail("Das sieht nicht nach einem Notion-Schlüssel aus (beginnt mit ntn_).");
  await saveNotionKey(k);
  return { ok: true };
}

export async function removeNotionKeyAction(): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  await removeNotionKey();
  return { ok: true };
}

export async function savePipelineSettingsAction(s: PipelineSettings): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const databaseId = String(s.databaseId ?? "").trim().replace(/-/g, "").match(/[0-9a-f]{32}/i)?.[0] ?? "";
  if (!databaseId) return fail("Die Datenbank-ID hat 32 Zeichen. Am einfachsten den Notion-Link einfügen.");
  const ziel = money(s.ziel);
  if (!ziel) return fail("Ziel in Euro, zum Beispiel 25000");
  if (!DATE.test(s.ab) || !DATE.test(s.bis) || s.ab > s.bis) return fail("Zeitraum: Datum von und bis prüfen");
  const tage = Math.round(Number(s.tage));
  if (!(tage >= 1 && tage <= 60)) return fail("Tage ohne Kontakt: zwischen 1 und 60");
  await savePipelineSettings({ databaseId, ziel, ab: s.ab, bis: s.bis, tage });
  return { ok: true };
}

export async function syncPipelineAction(): Promise<Result<{ count: number }>> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  try {
    return { ok: true, data: await syncPipeline() };
  } catch (err) {
    return fail(notionErrorText(err));
  }
}

export async function markContactAction(id: string): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  if (!ID.test(id)) return fail("Unbekannter Deal");
  await markContact(id);
  return { ok: true };
}

// Bis zum nächsten Entscheidungsfenster zurückstellen (ohne Fenster: einen Tag)
export async function snoozeDealAction(id: string): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  if (!ID.test(id)) return fail("Unbekannter Deal");
  const next = await nextWindow();
  await snoozeDeal(id, next?.at ?? new Date(Date.now() + 24 * 3600_000));
  return { ok: true };
}

export async function saveDealRuleAction(id: string, r: { zielWert: string; monatlich: string; laufzeitMonate: string }): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  if (!ID.test(id)) return fail("Unbekannter Deal");
  const zielWert = money(r.zielWert);
  const monatlich = money(r.monatlich);
  if (zielWert === undefined || monatlich === undefined) return fail("Beträge als Zahl, zum Beispiel 8000");
  const lz = r.laufzeitMonate === "" || r.laufzeitMonate == null ? null : Math.round(Number(r.laufzeitMonate));
  if (lz !== null && !(lz >= 1 && lz <= 60)) return fail("Laufzeit in Monaten, 1 bis 60, oder leer lassen");
  await saveDealRule(id, { zielWert, monatlich, laufzeitMonate: lz });
  return { ok: true };
}
