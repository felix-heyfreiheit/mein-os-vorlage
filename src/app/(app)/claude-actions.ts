"use server";

import { hasSession } from "@/lib/auth";
import { runBraindump, type BraindumpResult } from "@/lib/braindump";
import { claudeErrorText, removeClaudeKey, saveClaudeKey } from "@/lib/claude";

// Erwartbare Fehler kommen als Rückgabewert, nicht als Ausnahme (Next zeigt Ausnahmetexte in Produktion nicht an).
type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

async function session(): Promise<boolean> {
  return hasSession();
}

export async function saveClaudeKeyAction(key: string): Promise<Result> {
  if (!(await session())) return { ok: false, error: "Nicht angemeldet" };
  const k = typeof key === "string" ? key.trim() : "";
  if (!k.startsWith("sk-ant-") || k.length < 30) return { ok: false, error: "Das sieht nicht nach einem Claude-API-Schlüssel aus (beginnt mit sk-ant-)." };
  await saveClaudeKey(k);
  return { ok: true };
}

export async function removeClaudeKeyAction(): Promise<Result> {
  if (!(await session())) return { ok: false, error: "Nicht angemeldet" };
  await removeClaudeKey();
  return { ok: true };
}

export async function braindumpAction(text: string): Promise<Result<BraindumpResult>> {
  if (!(await session())) return { ok: false, error: "Nicht angemeldet" };
  if (typeof text !== "string" || !text.trim()) return { ok: false, error: "Schreib erst etwas auf." };
  try {
    return { ok: true, data: await runBraindump(text) };
  } catch (err) {
    console.error("Braindump:", err);
    return { ok: false, error: claudeErrorText(err) };
  }
}
