"use server";

import { hasSession } from "@/lib/auth";
import { planDays, type PlanTask } from "@/lib/fokus-plan";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

// Weitere Tage für Planen nachladen, beim Scrollen nach rechts oder links (27.11.2026)
export async function loadPlanDays(from: string, to: string): Promise<PlanTask[]> {
  if (!(await hasSession())) throw new Error("Nicht angemeldet");
  if (typeof from !== "string" || typeof to !== "string" || !ISO.test(from) || !ISO.test(to) || from > to) throw new Error("Ungültiger Zeitraum");
  const span = (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000;
  if (span > 120) throw new Error("Zeitraum zu lang");
  return planDays(from, to);
}
