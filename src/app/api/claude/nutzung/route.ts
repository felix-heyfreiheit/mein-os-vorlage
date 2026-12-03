import { hasSession } from "@/lib/auth";
import { hookTokenValid, runningCount } from "@/lib/claude-sessions";
import { claudeUsageView, saveClaudeUsage } from "@/lib/claude-nutzung";

export const dynamic = "force-dynamic";

// Die Sidebar holt hier alle paar Minuten Nutzung und laufende Sessions nach, ohne die Seite neu zu laden.
export async function GET() {
  if (!(await hasSession())) return Response.json({ error: "Nicht angemeldet" }, { status: 401 });
  const [usage, running] = await Promise.all([claudeUsageView().catch(() => null), runningCount().catch(() => 0)]);
  return Response.json({ usage, running }, { headers: { "Cache-Control": "no-store" } });
}

// Der Läufer auf deinem Mac meldet hier die Claude-Nutzung (Bearer CLAUDE_HOOK_TOKEN).
export async function POST(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return Response.json({ error: "Ungültig" }, { status: 400 });
  try {
    if (!(await saveClaudeUsage(b))) return Response.json({ error: "Ungültig" }, { status: 400 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error("[nutzung]", err);
    return Response.json({ error: "Konnte nicht gespeichert werden" }, { status: 500 });
  }
}
