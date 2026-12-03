import { after } from "next/server";
import { claudeKeyHint } from "@/lib/claude";
import { fathomSettings, importMeeting, rejected, unsealSecret, verifySignature } from "@/lib/fathom";
import { analyzeNote } from "@/lib/notiz-claude";

// Fathom ruft hier nach jedem fertigen Meeting an (Ereignis „New meeting content ready“).
// Nur mit gültiger Signatur. Was der Titel-Filter nicht freigibt, wird verworfen und nicht gespeichert.

export const maxDuration = 300;

export async function POST(request: Request) {
  const settings = await fathomSettings();
  const secret = unsealSecret(settings);
  if (!secret) return Response.json({ error: "Nicht eingerichtet" }, { status: 503 });

  const body = await request.text();
  if (body.length > 5_000_000 || !verifySignature(secret, request.headers, body)) {
    await rejected();
    return Response.json({ error: "Signatur ungültig" }, { status: 401 });
  }

  let meeting: unknown;
  try {
    meeting = JSON.parse(body);
  } catch {
    return Response.json({ error: "Kein JSON" }, { status: 400 });
  }
  if (!meeting || typeof meeting !== "object") return Response.json({ error: "Kein Meeting" }, { status: 400 });

  const id = await importMeeting(meeting as Parameters<typeof importMeeting>[0], settings);
  // Auswertung durch Claude erst nach der Antwort, damit Fathom nicht wartet
  if (id && (await claudeKeyHint())) {
    after(async () => {
      try {
        await analyzeNote(id);
      } catch (err) {
        console.error("Fathom-Auswertung:", err);
      }
    });
  }
  return Response.json({ ok: true, imported: id !== null });
}
