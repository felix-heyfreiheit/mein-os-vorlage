import { hasSession } from "@/lib/auth";
import { appNotificationsAfter } from "@/lib/push";

export const dynamic = "force-dynamic";

// Mac-App: neue Mitteilungen seit ?after=<nummer>. Ohne after nur die aktuelle Nummer (Startpunkt).
export async function GET(req: Request) {
  if (!(await hasSession())) return Response.json({ error: "Nicht angemeldet" }, { status: 401 });
  const raw = new URL(req.url).searchParams.get("after");
  const after = raw !== null && /^\d+$/.test(raw) ? Number(raw) : null;
  return Response.json(await appNotificationsAfter(after), { headers: { "Cache-Control": "no-store" } });
}
