import "server-only";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { CLAUDE_MODEL, PROFIL_KONTEXT, claudeClient } from "./claude";
import { addVaultNote, createTaskFor, openTasks, projectAndAreaNames, updateTaskFor } from "./assistant-data";
import { db } from "./db";
import { TZ, todayISO } from "./format";
import { PROFIL } from "@/profil";

// Braindump: Du schreibst oder diktierst alles, was dir durch den Kopf geht.
// Claude sortiert: neue Aufgaben, erledigte Aufgaben, Notizen fürs Vault.

const Plan = z.object({
  neue_aufgaben: z
    .array(
      z.object({
        titel: z.string().describe("Kurz, als Tätigkeit formuliert"),
        notiz: z.string().describe("Details aus dem Braindump, sonst leer"),
        faellig: z.string().describe(`JJJJ-MM-TT, nur wenn ${PROFIL.name} ein Datum oder einen Tag nennt, sonst leer`),
        prioritaet: z.number().describe("0 keine, 1 niedrig, 2 mittel, 3 hoch"),
        bereich: z.string().describe("Exakter Name aus der Bereichsliste oder leer"),
        projekt: z.string().describe("Exakter Name aus der Projektliste oder leer"),
        heute: z.boolean().describe("true, wenn es heute erledigt werden soll"),
      }),
    )
    .describe(`Neue Aufgaben, nur wenn ${PROFIL.name} etwas tun will oder muss`),
  erledigt: z
    .array(z.object({ id: z.number(), grund: z.string() }))
    .describe(`Bestehende offene Aufgaben (ID aus der Liste), die ${PROFIL.name} als erledigt meldet. Nur bei klarer Zuordnung.`),
  notizen: z
    .array(z.object({ titel: z.string(), inhalt: z.string().describe(`Sauber formuliert als Markdown, ${PROFIL.genitiv} Gedanken bewahren`) }))
    .describe("Gedanken, Ideen, Wissen, Reflexion, alles ohne konkreten nächsten Schritt"),
  antwort: z.string().describe(`Ein bis zwei kurze Sätze an ${PROFIL.name}, was du gemacht hast`),
});

export type BraindumpResult = {
  created: { id: number; title: string }[];
  done: { id: number; title: string }[];
  notes: { id: number; title: string }[];
  reply: string;
};

export async function runBraindump(text: string): Promise<BraindumpResult> {
  const input = text.trim().slice(0, 20000);
  if (!input) throw new Error("Der Braindump ist leer.");
  const [tasks, names] = await Promise.all([openTasks(), projectAndAreaNames()]);
  const now = new Date();
  const weekday = new Intl.DateTimeFormat("de-DE", { weekday: "long", timeZone: TZ }).format(now);

  const client = await claudeClient();
  const response = await client.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: 8000,
    output_config: { effort: "low", format: zodOutputFormat(Plan) },
    system: [
      { type: "text", text: PROFIL_KONTEXT },
      {
        type: "text",
        text: `Aufgabe jetzt: Sortiere ${PROFIL.genitiv} Braindump. Lege nur an, was wirklich drinsteht. Erfinde keine Aufgaben. Ein Gedanke kann eine Aufgabe und zugleich eine Notiz sein, aber vermeide Doppeltes. Ordne Bereich und Projekt nur zu, wenn es eindeutig ist, und nutze dann genau die Schreibweise aus den Listen.`,
      },
    ],
    messages: [
      {
        role: "user",
        content: `Heute ist ${weekday}, ${todayISO(now)}.

Bereiche: ${names.bereiche.join(", ") || "keine"}
Projekte: ${names.projekte.join(", ") || "keine"}

Offene Aufgaben (JSON):
${JSON.stringify(tasks.map((t) => ({ id: t.id, titel: t.titel, status: t.status, projekt: t.projekt })))}

Braindump:
"""
${input}
"""`,
      },
    ],
  });

  const plan = response.parsed_output;
  if (!plan) throw new Error("Claude hat keine verwertbare Antwort geliefert. Bitte noch einmal versuchen.");

  const openIds = new Set(tasks.map((t) => t.id));
  const result: BraindumpResult = { created: [], done: [], notes: [], reply: plan.antwort };

  for (const t of plan.neue_aufgaben.slice(0, 30)) {
    result.created.push(
      await createTaskFor(
        {
          title: t.titel,
          notes: t.notiz,
          due: t.faellig || null,
          priority: t.prioritaet,
          area: t.bereich,
          project: t.projekt,
          column: t.heute ? "heute" : "inbox",
        },
        "braindump",
      ),
    );
  }
  for (const d of plan.erledigt) {
    if (!openIds.has(d.id)) continue;
    const r = await updateTaskFor(d.id, { status: "erledigt" });
    result.done.push({ id: r.id, title: r.title });
  }
  for (const n of plan.notizen.slice(0, 10)) {
    result.notes.push({ id: await addVaultNote(n.titel, n.inhalt, "braindump"), title: n.titel });
  }

  await db().query("INSERT INTO braindumps (text, result) VALUES ($1, $2)", [input, JSON.stringify(result)]);
  return result;
}
