import { hookTokenValid } from "@/lib/claude-sessions";
import { finishRun, linkSession, nightDue, nightQueue, nightSettings, ping, setProblem, startRun, unlinkedItems, updateItem } from "@/lib/nachtschicht";

// Schnittstelle für den Nachtschicht-Läufer auf deinem Mac (Bearer CLAUDE_HOOK_TOKEN, wie die Hooks).
export async function GET(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  await ping();
  const [due, settings, tasks, unlinked] = await Promise.all([nightDue(), nightSettings(), nightQueue(), unlinkedItems()]);
  return Response.json({ ...due, settings, tasks, unlinked });
}

const STATUS = new Set(["laeuft", "fertig", "braucht_dich", "fehler"]);

export async function POST(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return Response.json({ error: "Ungültig" }, { status: 400 });
  try {
    if (b.action === "start") return Response.json({ runId: await startRun(String(b.trigger ?? "zeit")) });
    if (b.action === "link") {
      const taskId = Number(b.taskId);
      const cli = String(b.cliSessionId ?? "");
      const local = String(b.localSessionId ?? "");
      if (!Number.isInteger(taskId) || !/^[A-Za-z0-9-]{8,100}$/.test(cli) || !/^local_[A-Za-z0-9-]{8,90}$/.test(local)) {
        return Response.json({ error: "Ungültig" }, { status: 400 });
      }
      await linkSession(taskId, cli, local);
      return Response.json({ ok: true });
    }
    if (b.action === "problem") {
      await setProblem(String(b.text ?? "unbekannt"));
      return Response.json({ ok: true });
    }
    const runId = Number(b.runId);
    if (!Number.isInteger(runId) || runId <= 0) return Response.json({ error: "runId fehlt" }, { status: 400 });
    if (b.action === "item") {
      const taskId = Number(b.taskId);
      const status = String(b.status);
      if (!Number.isInteger(taskId) || !STATUS.has(status)) return Response.json({ error: "Ungültig" }, { status: 400 });
      await updateItem({ runId, taskId, status: status as "laeuft", summary: String(b.summary ?? "").slice(0, 4000), details: b.details ?? {} });
      return Response.json({ ok: true });
    }
    if (b.action === "finish") {
      await finishRun(runId);
      return Response.json({ ok: true });
    }
    return Response.json({ error: "Unbekannte Aktion" }, { status: 400 });
  } catch (err) {
    console.error("[nachtschicht]", err);
    return Response.json({ error: "Konnte nicht gespeichert werden" }, { status: 500 });
  }
}
