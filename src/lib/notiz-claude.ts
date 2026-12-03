import "server-only";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { CLAUDE_MODEL, PROFIL_KONTEXT, claudeClient } from "./claude";
import { db } from "./db";
import { getNote, type Suggestion } from "./notizen";
import { PROFIL } from "@/profil";

// Claude liest eine Notiz (bei Meetings mit Transkript) und schreibt eine kurze Zusammenfassung
// plus Aufgabenvorschläge. Aufs Board kommt nichts von allein, du übernimmst jeden Vorschlag per Klick.

const Auswertung = z.object({
  zusammenfassung: z.string().describe("Markdown, kurz: worum ging es, was wurde entschieden, was ist offen. Höchstens 12 Zeilen."),
  aufgaben: z
    .array(
      z.object({
        titel: z.string().describe("Kurz, als Tätigkeit formuliert"),
        notiz: z.string().describe("Ein bis zwei Sätze Kontext aus dem Gespräch, sonst leer"),
      }),
    )
    .describe(`Nur Aufgaben, die ${PROFIL.name} selbst erledigen oder anstoßen muss. Nichts erfinden. Leer, wenn es keine gibt.`),
});

const MAX_INPUT = 120000;

export async function analyzeNote(id: number): Promise<void> {
  const note = await getNote(id, { ohneGesperrte: true });
  if (!note) throw new Error("Notiz nicht gefunden");
  const parts: string[] = [`Titel: ${note.title || "ohne Titel"}`];
  if (note.meeting?.start) parts.push(`Meeting am ${note.meeting.start}`);
  if (note.meeting?.invitees?.length) parts.push(`Teilnehmende: ${note.meeting.invitees.map((i) => i.name).join(", ")}`);
  if (note.body.trim()) parts.push(`${PROFIL.genitiv} eigene Notizen:\n${note.body.trim()}`);
  if (note.meeting?.fathomSummary) parts.push(`Zusammenfassung von Fathom:\n${note.meeting.fathomSummary}`);
  if (note.transcript) parts.push(`Transkript:\n${note.transcript}`);
  const input = parts.join("\n\n").slice(0, MAX_INPUT);
  if (input.length < 40) throw new Error("In der Notiz steht noch zu wenig für eine Auswertung.");

  const client = await claudeClient();
  const response = await client.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: 6000,
    output_config: { effort: "low", format: zodOutputFormat(Auswertung) },
    system: [
      { type: "text", text: PROFIL_KONTEXT },
      {
        type: "text",
        text: `Aufgabe jetzt: Werte die Notiz aus. Schreib eine knappe Zusammenfassung auf Deutsch und schlag Aufgaben für ${PROFIL.name} vor. Aufgaben anderer Personen nur, wenn ${PROFIL.name} nachhaken muss, dann als „Bei … nachhaken: …“.`,
      },
    ],
    messages: [{ role: "user", content: `"""\n${input}\n"""` }],
  });
  const out = response.parsed_output;
  if (!out) throw new Error("Claude hat keine verwertbare Antwort geliefert. Bitte noch einmal versuchen.");

  // Schon übernommene Vorschläge bleiben stehen, offene werden ersetzt
  const kept = note.suggestions.filter((s) => s.taskId);
  const fresh: Suggestion[] = out.aufgaben
    .slice(0, 15)
    .filter((a) => a.titel.trim() && !kept.some((k) => k.titel.toLowerCase() === a.titel.trim().toLowerCase()))
    .map((a) => ({ titel: a.titel.trim().slice(0, 300), notiz: a.notiz.trim(), taskId: null, verworfen: false }));
  await db().query("UPDATE notes SET summary = $1, suggestions = $2, analyzed_at = now() WHERE id = $3", [
    out.zusammenfassung.trim(),
    JSON.stringify([...kept, ...fresh]),
    id,
  ]);
}
