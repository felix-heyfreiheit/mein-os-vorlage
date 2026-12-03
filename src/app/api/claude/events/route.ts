import { handleEvent, hookTokenValid, parseEvent } from "@/lib/claude-sessions";
import { notifyBlocked } from "@/lib/scheduler";

// Empfängt Ereignisse der Claude-Code-Hooks vom Mac (Bearer-Token CLAUDE_HOOK_TOKEN).
export async function POST(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) {
    return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  }
  const event = parseEvent(await request.json().catch(() => null));
  if (!event) return Response.json({ error: "Ereignis ungültig" }, { status: 400 });
  try {
    const { routine } = await handleEvent(event);
    // Claude ist blockiert: auf Wunsch sofort melden (sonst sammelt die Inbox bis zum nächsten Fenster). Routinen nicht.
    if (event.event === "Notification" && !routine) void notifyBlocked(event.title).catch((err) => console.error("[push]", err));
    return Response.json({ ok: true });
  } catch (err) {
    console.error("[claude-events]", err);
    return Response.json({ error: "Konnte nicht gespeichert werden" }, { status: 500 });
  }
}
