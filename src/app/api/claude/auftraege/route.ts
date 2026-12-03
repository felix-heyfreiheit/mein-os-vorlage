import { hookTokenValid } from "@/lib/claude-sessions";
import { JOB_STATUS, type JobStatus, claimJob, finishJob, jobsForMac, linkJob } from "@/lib/auftraege";

// Schnittstelle für den Läufer auf deinem Mac (Bearer CLAUDE_HOOK_TOKEN, wie Hooks und Nachtschicht):
// Aufträge aus der Spalte „Bei Claude“ abholen, übernehmen, Ergebnis melden, Chat verknüpfen.
export async function GET(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  try {
    return Response.json(await jobsForMac());
  } catch (err) {
    console.error("[auftraege]", err);
    return Response.json({ error: "Konnte nicht gelesen werden" }, { status: 500 });
  }
}

const SESSION = /^[A-Za-z0-9-]{8,100}$/;

export async function POST(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return Response.json({ error: "Nicht erlaubt" }, { status: 401 });
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const jobId = Number(b?.jobId);
  if (!b || !Number.isInteger(jobId) || jobId <= 0) return Response.json({ error: "Ungültig" }, { status: 400 });
  try {
    if (b.action === "start") {
      const sessionId = String(b.sessionId ?? "");
      if (!SESSION.test(sessionId)) return Response.json({ error: "Ungültig" }, { status: 400 });
      return Response.json({ ok: await claimJob(jobId, sessionId) });
    }
    if (b.action === "done") {
      const status = String(b.status) as JobStatus;
      if (!JOB_STATUS.has(status)) return Response.json({ error: "Ungültig" }, { status: 400 });
      await finishJob(jobId, status, String(b.summary ?? ""), b.details ?? {});
      return Response.json({ ok: true });
    }
    if (b.action === "link") {
      const cli = String(b.cliSessionId ?? "");
      const local = String(b.localSessionId ?? "");
      if (!SESSION.test(cli) || !/^local_[A-Za-z0-9-]{8,90}$/.test(local)) return Response.json({ error: "Ungültig" }, { status: 400 });
      await linkJob(jobId, cli, local);
      return Response.json({ ok: true });
    }
    return Response.json({ error: "Unbekannte Aktion" }, { status: 400 });
  } catch (err) {
    console.error("[auftraege]", err);
    return Response.json({ error: "Konnte nicht gespeichert werden" }, { status: 500 });
  }
}
