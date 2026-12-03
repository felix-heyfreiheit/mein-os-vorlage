import { hookTokenValid } from "@/lib/claude-sessions";
import { sendPush } from "@/lib/push";

export const dynamic = "force-dynamic";

// Claude-Routinen auf deinem Mac schicken hier eine Push-Mitteilung (Bearer CLAUDE_HOOK_TOKEN),
// etwa eine Routine, die dich an etwas erinnert oder etwas Wichtiges gefunden hat.
export async function POST(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const title = typeof b?.title === "string" ? b.title.trim().slice(0, 120) : "";
  const body = typeof b?.body === "string" ? b.body.trim().slice(0, 500) : "";
  const rawUrl = typeof b?.url === "string" ? b.url.trim() : "";
  // Nur eigene Seiten oder Gmail als Ziel, keine beliebigen Links
  const url = rawUrl.startsWith("/") || rawUrl.startsWith("https://mail.google.com/") ? rawUrl : "/";
  const tag = typeof b?.tag === "string" ? b.tag.replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "claude" : "claude";
  if (!title) return Response.json({ error: "Titel fehlt" }, { status: 400 });
  try {
    const r = await sendPush({ title, body, url, tag });
    return Response.json({ ok: true, ...r });
  } catch (err) {
    console.error("[push]", err);
    return Response.json({ error: "Push fehlgeschlagen" }, { status: 500 });
  }
}
