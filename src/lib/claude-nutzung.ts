import "server-only";
import { TZ } from "./format";
import { getSetting, setSetting } from "./settings";

// Claude-Nutzung aus deinem Abo (5-Stunden-Fenster und Woche). Der Läufer auf dem Mac fragt sie
// alle 5 Minuten bei Anthropic ab (mit der Anmeldung der Claude-CLI) und meldet sie per
// POST /api/claude/nutzung. Der Server kommt selbst nicht an die Anmeldung.

export type UsageWindow = { pct: number; resetsAt: string | null };
export type ClaudeUsage = { fiveHour: UsageWindow | null; sevenDay: UsageWindow | null; at: string };

const KEY = "claude_usage";

export async function claudeUsage(): Promise<ClaudeUsage | null> {
  return getSetting<ClaudeUsage | null>(KEY, null);
}

function window(v: unknown): UsageWindow | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const pct = Number(o.pct);
  if (!Number.isFinite(pct)) return null;
  const resets = typeof o.resetsAt === "string" && !Number.isNaN(Date.parse(o.resetsAt)) ? new Date(o.resetsAt).toISOString() : null;
  return { pct: Math.min(100, Math.max(0, pct)), resetsAt: resets };
}

// Fertig für die Sidebar, auf dem Server gerechnet (gleicher Text beim Hydrieren)
export type UsageRow = { label: string; pct: number; hint: string | null };
export type UsageView = { rows: UsageRow[]; stale: string | null };

const STALE_MS = 30 * 60_000;
const at = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("de-DE", { ...o, timeZone: TZ }).format(new Date(iso));
const time = (iso: string) => at(iso, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export async function claudeUsageView(): Promise<UsageView | null> {
  const u = await claudeUsage();
  if (!u) return null;
  const rows: UsageRow[] = [];
  // Ist das Fenster seit der letzten Meldung abgelaufen, steht es wieder bei null
  const over = (w: UsageWindow) => !!w.resetsAt && Date.parse(w.resetsAt) <= Date.now();
  if (u.fiveHour) {
    const w = u.fiveHour;
    rows.push(over(w) ? { label: "5 Stunden", pct: 0, hint: "frei" } : { label: "5 Stunden", pct: Math.round(w.pct), hint: w.resetsAt ? `neu um ${time(w.resetsAt)}` : null });
  }
  if (u.sevenDay) {
    const w = u.sevenDay;
    const r = w.resetsAt;
    rows.push(over(w) ? { label: "Woche", pct: 0, hint: "frei" } : { label: "Woche", pct: Math.round(w.pct), hint: r ? `neu ${at(r, { weekday: "short" }).replace(".", "")} ${time(r)}` : null });
  }
  const old = Date.now() - Date.parse(u.at) > STALE_MS;
  return { rows, stale: old ? `Stand ${at(u.at, { day: "numeric", month: "numeric" })} ${time(u.at)}` : null };
}

export async function saveClaudeUsage(body: Record<string, unknown>): Promise<boolean> {
  const fiveHour = window(body.fiveHour);
  const sevenDay = window(body.sevenDay);
  if (!fiveHour && !sevenDay) return false;
  await setSetting(KEY, { fiveHour, sevenDay, at: new Date().toISOString() } satisfies ClaudeUsage);
  return true;
}
