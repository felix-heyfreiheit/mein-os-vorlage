"use server";

import { hasSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { removeSubscription, saveSubscription, savePushPrefs, sendPush, type PushPrefs } from "@/lib/push";
import { nextWindow } from "@/lib/scheduler";
import { PROFIL } from "@/profil";

// Entscheidungs-Inbox und Benachrichtigungen. Erwartbare Fehler als Rückgabewert.
type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string): Result => ({ ok: false, error });

function id(v: unknown): number | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Bis zum nächsten Entscheidungsfenster zurückstellen (ohne Fenster: 3 Stunden)
export async function snoozeDecision(taskId: number): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const n = id(taskId);
  if (!n) return fail("Unbekannte Karte");
  const next = await nextWindow();
  const until = next?.at ?? new Date(Date.now() + 3 * 3600_000);
  await db().query("UPDATE tasks SET snoozed_until = $1 WHERE id = $2", [until, n]);
  return { ok: true };
}

export async function doneDecision(taskId: number): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const n = id(taskId);
  if (!n) return fail("Unbekannte Karte");
  await db().query(
    "UPDATE tasks SET column_id = (SELECT id FROM board_columns WHERE role = 'done'), completed_at = now(), snoozed_until = NULL, updated_at = now() WHERE id = $1",
    [n],
  );
  return { ok: true };
}

export async function unsnoozeDecision(taskId: number): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const n = id(taskId);
  if (!n) return fail("Unbekannte Karte");
  await db().query("UPDATE tasks SET snoozed_until = NULL WHERE id = $1", [n]);
  return { ok: true };
}

// ---------- Push ----------

export async function savePushSubscription(sub: { endpoint?: string; keys?: { p256dh?: string; auth?: string } }, label: string): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  if (!sub?.endpoint?.startsWith("https://") || !sub.keys?.p256dh || !sub.keys?.auth) return fail("Ungültige Anmeldung des Geräts");
  await saveSubscription({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, String(label ?? "Gerät"));
  return { ok: true };
}

export async function removePushSubscription(subId: number): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const n = id(subId);
  if (!n) return fail("Unbekanntes Gerät");
  await removeSubscription(n);
  return { ok: true };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function savePushPrefsAction(p: PushPrefs): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  if (!TIME.test(p.morning)) return fail("Uhrzeit für den Morgen-Push: Format 07:00");
  const windows = [...new Set((p.windows ?? []).map((w) => w.trim()).filter(Boolean))];
  const bad = windows.find((w) => !TIME.test(w));
  if (bad) return fail(`Keine gültige Uhrzeit: ${bad}`);
  if (windows.length > 8) return fail("Höchstens 8 Fenster");
  await savePushPrefs({ morningOn: !!p.morningOn, morning: p.morning, windowsOn: !!p.windowsOn, windows: windows.sort(), urgent: !!p.urgent });
  return { ok: true };
}

export async function sendTestPush(): Promise<Result> {
  if (!(await hasSession())) return fail("Nicht angemeldet");
  const r = await sendPush({ title: `${PROFIL.os}`, body: "Testnachricht: Benachrichtigungen kommen an.", url: "/einstellungen/benachrichtigungen", tag: "test" });
  // Die Mac-App holt sich die Nachricht selbst ab, auch wenn kein Browser-Gerät angemeldet ist
  if (r.sent === 0 && r.failed > 0) return fail("Kein Gerät hat die Nachricht angenommen.");
  return { ok: true };
}
