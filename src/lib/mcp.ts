import "server-only";
import { z } from "zod";
import { addVaultNote, createTaskFor, openTasks, updateTaskFor } from "./assistant-data";
import { afterMove, columnRoles } from "./auftraege";
import { listSessions } from "./claude-sessions";
import { listAreas, listProjects } from "./data";
import { addEntry, findGoal, getGoalRow, listObjectives } from "./ziele";
import { CONFIDENCE, goalProgress, objectiveProgress, paceText } from "./ziele-shared";
import { db } from "./db";
import { addDays, todayISO } from "./format";
import { listDecisions } from "./inbox";
import { loadKalender } from "./kalender-data";
import { getNote, listNotes, noteMarkdown } from "./notizen";
import { listDeals, pipelineStats } from "./pipeline";
import { nextWindow } from "./scheduler";
import { eventTimeLabel, zoned } from "./zeit";
import { PROFIL } from "@/profil";

// Mein OS als MCP-Server (Streamable HTTP, ohne Sitzungen, Antworten als JSON).
// Eingetragen in claude.ai als eigener Connector, damit jede Claude-Oberfläche das OS kennt.
// Was sendet oder Termine anlegt, wird nie direkt ausgeführt, sondern landet als Karte in „Freigabe nötig“.

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS = `${PROFIL.os} ist ${PROFIL.genitiv} persönliches Dashboard (Aufgaben-Board, Projekte, Ziele, Google Kalender, Freelance-Pipeline, Entscheidungs-Inbox, Claude-Sessions, Notizen).
Antworte ${PROFIL.name} auf Deutsch. Zeiten gelten in der Ortszeit (${PROFIL.zeitzone}).
Termine legst du nie selbst an: termin_vorschlagen erzeugt eine Karte, ${PROFIL.name} legt den Termin per Klick an. E-Mails, Nachrichten und Zahlungen gibt es hier nicht.`;

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Datum als JJJJ-MM-TT");
const TIME = z.string().regex(/^\d{2}:\d{2}$/, "Uhrzeit als HH:MM");
const ID = z.number().int().positive();

type Annotations = { title: string; readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
type Tool = { description: string; input: z.ZodObject; annotations: Annotations; run: (a: Record<string, unknown>) => Promise<unknown> };

const read = (title: string): Annotations => ({ title, readOnlyHint: true, openWorldHint: false });
const write = (title: string, idempotent = false): Annotations => ({ title, readOnlyHint: false, destructiveHint: false, idempotentHint: idempotent, openWorldHint: false });

class ToolError extends Error {}

// Spalte per Rolle (inbox, heute, nachtschicht, erledigt …) oder per Namen
const ROLE_ALIAS: Record<string, string> = {
  inbox: "inbox",
  heute: "today",
  today: "today",
  nachtschicht: "night",
  night: "night",
  claude: "claude",
  "bei claude": "claude",
  freigabe: "review",
  review: "review",
  "freigabe nötig": "review",
  erledigt: "done",
  done: "done",
};

async function columnFor(name: string): Promise<{ id: number; name: string; role: string | null }> {
  const key = name.trim().toLowerCase();
  const { rows } = await db().query(
    "SELECT id, name, role FROM board_columns WHERE role = $1 OR lower(name) = $2 ORDER BY (role = $1) DESC NULLS LAST LIMIT 1",
    [ROLE_ALIAS[key] ?? "", key],
  );
  if (!rows[0]) {
    const all = await db().query("SELECT name FROM board_columns ORDER BY position");
    throw new ToolError(`Spalte „${name}“ gibt es nicht. Vorhanden: ${all.rows.map((r) => r.name).join(", ")}`);
  }
  return rows[0];
}

async function moveTask(id: number, column: { id: number }): Promise<void> {
  const before = await columnRoles([id]);
  const { rowCount } = await db().query(
    `UPDATE tasks SET column_id = $2,
       position = COALESCE((SELECT max(position) FROM tasks WHERE column_id = $2), 0) + 1,
       completed_at = CASE WHEN (SELECT role FROM board_columns WHERE id = $2) = 'done' THEN COALESCE(completed_at, now()) ELSE NULL END,
       snoozed_until = NULL, updated_at = now()
     WHERE id = $1`,
    [id, column.id],
  );
  if (!rowCount) throw new ToolError(`Aufgabe ${id} gibt es nicht`);
  await afterMove(before); // nach „Bei Claude“: Claude fängt auf deinem Mac sofort an
}

async function taskDetail(id: number) {
  const { rows } = await db().query(
    `SELECT t.id, t.title AS titel, c.name AS spalte, to_char(t.due_date, 'YYYY-MM-DD') AS faellig, t.priority AS prioritaet,
            p.title AS projekt, a.name AS bereich, t.notes AS notiz, t.stand, t.session_url AS link,
            to_char(t.created_at AT TIME ZONE '${PROFIL.zeitzone}', 'YYYY-MM-DD HH24:MI') AS angelegt
     FROM tasks t JOIN board_columns c ON c.id = t.column_id
     LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN areas a ON a.id = t.area_id
     WHERE t.id = $1`,
    [id],
  );
  if (!rows[0]) throw new ToolError(`Aufgabe ${id} gibt es nicht`);
  return rows[0];
}

const TOOLS: Record<string, Tool> = {
  aufgaben_lesen: {
    description:
      `Liest ${PROFIL.genitiv} offene Aufgaben (ID, Titel, Spalte, fällig, Priorität 0 bis 3, Projekt, Bereich, Anfang der Notiz). Optional nach Text, Spalte oder Projekt filtern.`,
    input: z.object({
      suche: z.string().optional().describe("Suchbegriff in Titel oder Notiz"),
      spalte: z.string().optional().describe("z. B. Inbox, Heute, Nachtschicht, Bei Claude, Freigabe nötig"),
      projekt: z.string().optional(),
    }),
    annotations: read("Aufgaben lesen"),
    run: async (a) => {
      const q = String(a.suche ?? "").toLowerCase();
      const col = String(a.spalte ?? "").toLowerCase();
      const proj = String(a.projekt ?? "").toLowerCase();
      return (await openTasks(300)).filter(
        (t) =>
          (!q || t.titel.toLowerCase().includes(q) || t.notiz.toLowerCase().includes(q)) &&
          (!col || t.status.toLowerCase() === col) &&
          (!proj || (t.projekt ?? "").toLowerCase().includes(proj)),
      );
    },
  },
  aufgabe_lesen: {
    description: "Liest eine Aufgabe komplett: Notiz, Stand von Claude, Link zur Session.",
    input: z.object({ id: ID }),
    annotations: read("Aufgabe lesen"),
    run: async (a) => taskDetail(a.id as number),
  },
  aufgabe_anlegen: {
    description: `Legt eine neue Aufgabe in ${PROFIL.genitiv} Board an. Standard ist die Inbox, mit heute=true die Spalte Heute.`,
    input: z.object({
      titel: z.string().min(1),
      notiz: z.string().optional(),
      faellig: DATE.optional().describe("JJJJ-MM-TT"),
      prioritaet: z.number().int().min(0).max(3).optional().describe("0 keine, 1 niedrig, 2 mittel, 3 hoch"),
      bereich: z.string().optional().describe("Genauer Bereichsname, siehe projekte_lesen"),
      projekt: z.string().optional().describe("Genauer Projektname, siehe projekte_lesen"),
      heute: z.boolean().optional(),
    }),
    annotations: write("Aufgabe anlegen"),
    run: async (a) => {
      const r = await createTaskFor(
        {
          title: a.titel as string,
          notes: a.notiz as string,
          due: (a.faellig as string) ?? null,
          priority: a.prioritaet as number,
          area: a.bereich as string,
          project: a.projekt as string,
          column: a.heute ? "heute" : "inbox",
        },
        "connector",
      );
      return `Angelegt mit ID ${r.id}: ${r.title}`;
    },
  },
  aufgabe_aendern: {
    description: "Ändert Titel, Notiz (ersetzt sie ganz), Fälligkeit (leerer Text entfernt sie) oder Priorität einer Aufgabe.",
    input: z.object({
      id: ID,
      titel: z.string().optional(),
      notiz: z.string().optional(),
      faellig: z.union([DATE, z.literal("")]).optional().describe("JJJJ-MM-TT oder leer"),
      prioritaet: z.number().int().min(0).max(3).optional(),
    }),
    annotations: write("Aufgabe ändern", true),
    run: async (a) => {
      const r = await updateTaskFor(a.id as number, {
        title: a.titel as string | undefined,
        notes: a.notiz as string | undefined,
        ...("faellig" in a ? { due: (a.faellig as string) || null } : {}),
        priority: a.prioritaet as number | undefined,
      });
      return `Aufgabe ${r.id} („${r.title}“) geändert, steht in ${r.status}.`;
    },
  },
  aufgabe_verschieben: {
    description:
      `Verschiebt eine Aufgabe in eine andere Spalte: Inbox, Heute, Nachtschicht (Claude arbeitet sie nachts ab), Bei Claude (Claude fängt sofort auf ${PROFIL.genitiv} Mac an), Freigabe nötig, Erledigt oder eine eigene Spalte per Namen.`,
    input: z.object({ id: ID, spalte: z.string().min(1) }),
    annotations: write("Aufgabe verschieben", true),
    run: async (a) => {
      const col = await columnFor(a.spalte as string);
      await moveTask(a.id as number, col);
      return `Aufgabe ${a.id} steht jetzt in ${col.name}.`;
    },
  },
  projekte_lesen: {
    description: `Liest ${PROFIL.genitiv} Projekte mit Bereich, Status, Zeitraum und Fortschritt, dazu alle Bereichsnamen.`,
    input: z.object({}),
    annotations: read("Projekte lesen"),
    run: async () => {
      const [p, a] = await Promise.all([listProjects(), db().query("SELECT id, name FROM areas ORDER BY position, id")]);
      const area = new Map<number, string>(a.rows.map((r) => [r.id, r.name]));
      return {
        bereiche: a.rows.map((r) => r.name),
        projekte: p.map((x) => ({ titel: x.title, bereich: x.areaId ? area.get(x.areaId) : undefined, status: x.status, start: x.startDate, ende: x.endDate, aufgaben: x.total, erledigt: x.done })),
      };
    },
  },
  termine_lesen: {
    description:
      `Liest Termine aus ${PROFIL.genitiv} Google Kalender (seine Kalender und eingeblendete Kalender anderer) für höchstens 31 Tage. Ohne Angabe: heute bis in 7 Tagen. Zeiten in ${PROFIL.genitiv} Ortszeit.`,
    input: z.object({ von: DATE.optional().describe("JJJJ-MM-TT"), bis: DATE.optional().describe("JJJJ-MM-TT, einschließlich") }),
    annotations: read("Termine lesen"),
    run: async (a) => {
      const von = (a.von as string) ?? todayISO();
      let bis = (a.bis as string) ?? addDays(von, 7);
      if (bis < von) throw new ToolError("bis liegt vor von");
      if (bis > addDays(von, 31)) bis = addDays(von, 31);
      const k = await loadKalender(von, bis, true);
      if (k.state === "aus") return "Google Kalender ist nicht verbunden.";
      if (k.state === "fehler") throw new ToolError(k.problem);
      return {
        von,
        bis,
        termine: k.events.map((e) => ({
          titel: e.title,
          kalender: e.calendarName,
          tag: e.allDay ? e.start : zoned(new Date(e.start)).date,
          zeit: eventTimeLabel(e),
          ort: e.location || undefined,
          abgesagt: e.response === "declined" || undefined,
        })),
      };
    },
  },
  termin_vorschlagen: {
    description:
      `Schlägt ${PROFIL.name} einen Termin vor. Der Termin wird NICHT angelegt und niemand wird eingeladen: Es entsteht eine Karte in „Freigabe nötig“, ${PROFIL.name} legt den Termin selbst an.`,
    input: z.object({
      titel: z.string().min(1),
      datum: DATE,
      beginn: TIME,
      ende: TIME,
      ort: z.string().optional(),
      notiz: z.string().optional(),
      gaeste: z.array(z.string()).optional().describe("E-Mail-Adressen"),
    }),
    annotations: write("Termin vorschlagen"),
    run: async (a) => {
      const lines = [
        `Terminvorschlag aus dem Connector, noch nicht im Kalender.`,
        ``,
        `- Wann: ${a.datum}, ${a.beginn} bis ${a.ende}`,
        a.ort ? `- Ort: ${a.ort}` : "",
        (a.gaeste as string[] | undefined)?.length ? `- Gäste: ${(a.gaeste as string[]).join(", ")}` : "",
        a.notiz ? `\n${a.notiz}` : "",
      ].filter(Boolean);
      const r = await createTaskFor({ title: `Termin: ${a.titel}`, notes: lines.join("\n"), due: a.datum as string }, "connector");
      await moveTask(r.id, await columnFor("review"));
      await db().query("UPDATE tasks SET stand = $2, stand_at = now() WHERE id = $1", [r.id, `Termin vorschlagen: ${a.datum} ${a.beginn}`]);
      return `Vorschlag als Karte ${r.id} in „Freigabe nötig“ abgelegt. Der Termin ist noch nicht angelegt, ${PROFIL.name} entscheidet.`;
    },
  },
  pipeline_lesen: {
    description:
      `Liest ${PROFIL.genitiv} Freelance-Pipeline (Spiegel der Notion-Datenbank, nur lesend): Ziel und Stand, dazu jeder Deal mit Phase, Wert, nächstem Schritt, Tagen seit Kontakt und ob er liegt.`,
    input: z.object({ nur_offene: z.boolean().optional().describe("Nur Deals, die weder abgeschlossen noch verloren sind") }),
    annotations: read("Pipeline lesen"),
    run: async (a) => {
      const deals = await listDeals();
      const stats = await pipelineStats(deals);
      const list = a.nur_offene ? deals.filter((d) => !["Abgeschlossen", "Verloren"].includes(d.phase)) : deals;
      return {
        stand: stats,
        deals: list.map((d) => ({
          kunde: d.kunde,
          phase: d.phase,
          auftragswert: d.auftragswert,
          zaehlt_zum_ziel: d.zaehlt,
          monatlich: d.monatlich,
          leistung: d.leistung,
          quelle: d.quelle,
          eingang: d.eingang,
          naechster_termin: d.naechsterTermin,
          naechster_schritt: d.naechsterSchritt,
          verantwortlich: d.verantwortlich,
          tage_seit_kontakt: d.tageSeitKontakt,
          liegt: d.liegt,
        })),
      };
    },
  },
  ziele_lesen: {
    description:
      `Liest ${PROFIL.genitiv} Ziele als OKRs: Objectives (Bereich, Zeitraum, Warum, Fortschritt als Schnitt der KRs, letzter Wochen-Check-in mit Ampel) und darunter die Key Results: Art (zaehler, zahl, woche, janein, meilensteine), Quelle (manuell, habit, youtube, pipeline), Stand, Zielwert, Einheit, Fortschritt in Prozent, ob im Plan, letzte Einträge.`,
    input: z.object({ erreichte: z.boolean().optional().describe("Auch erreichte und archivierte Objectives zeigen") }),
    annotations: read("Ziele lesen"),
    run: async (a) => {
      const today = todayISO();
      const [objectives, areas] = await Promise.all([listObjectives(today), listAreas()]);
      return objectives
        .filter((o) => a.erreichte || (!o.doneAt && !o.archivedAt))
        .map((o) => {
          const op = objectiveProgress(o, today);
          const last = o.checkins[0];
          return {
            id: o.id,
            objective: o.title,
            bereich: areas.find((x) => x.id === o.areaId)?.name ?? null,
            ab: o.startDate,
            bis: o.dueDate,
            warum: o.notes || null,
            fortschritt_prozent: Math.round(op.pct),
            letzter_checkin: last ? { woche: last.weekStart, ampel: CONFIDENCE.find((c) => c.key === last.confidence)?.label ?? null, notiz: last.note } : null,
            erreicht_am: o.doneAt,
            archiviert: !!o.archivedAt,
            key_results: o.krs.filter((g) => a.erreichte || !g.doneAt).map((g) => {
          const p = goalProgress(g, today);
          return {
            id: g.id,
            titel: g.title,
            bereich: areas.find((x) => x.id === g.areaId)?.name ?? null,
            art: g.kind,
            quelle: g.source,
            stand: g.kind === "woche" ? g.weeks.at(-1)?.count ?? 0 : g.currentValue,
            wochen_geschafft: g.kind === "woche" && g.weeksTotal ? `${g.weeksMet} von ${g.weeksTotal}` : undefined,
            zielwert: g.targetValue,
            einheit: g.unit,
            start: g.startValue,
            ab: g.startDate,
            bis: g.dueDate,
            fortschritt_prozent: Math.round(p.pct),
            einordnung: paceText(p) || null,
            meilensteine: g.kind === "meilensteine" ? g.milestones.map((m) => ({ text: m.text, erledigt: m.done })) : undefined,
            letzte_eintraege: g.entries.slice(0, 5).map((e) => ({ tag: e.day, wert: e.value, schritt: e.delta, notiz: e.note })),
            entwurf: g.draft,
            erreicht_am: g.doneAt,
          };
            }),
          };
        });
    },
  },
  ziel_eintragen: {
    description:
      "Trägt bei einem Key Result einen Fortschritt ein. Art zahl: neuen Stand als wert (zum Beispiel Gewicht 84.2). Art zaehler: schritt hochzählen (Standard 1) oder Stand direkt als wert. Art woche: schritt (Standard 1, zum Beispiel ein Training). Key Result per ID oder Teil des Titels. Habit-, Pipeline- und YouTube-KRs laufen automatisch.",
    input: z.object({
      ziel: z.union([ID, z.string().min(1)]).describe("ID oder Teil des Titels"),
      wert: z.number().optional().describe("Neuer Stand (Art zahl)"),
      schritt: z.number().positive().max(100).optional().describe("Wie viel dazukommt (Art woche), Standard 1"),
      tag: DATE.optional().describe("Tag des Eintrags, Standard heute"),
      notiz: z.string().max(300).optional(),
    }),
    annotations: write("Ziel eintragen"),
    run: async (a) => {
      const id = await findGoal(a.ziel as string | number);
      if (!id) throw new ToolError(`Ziel „${a.ziel}“ gibt es nicht. Erst ziele_lesen aufrufen.`);
      const row = await getGoalRow(id);
      if (!row) throw new ToolError("Ziel gibt es nicht mehr");
      if (row.source !== "manuell")
        throw new ToolError(`„${row.title}“ rechnet das OS automatisch aus ${row.source === "pipeline" ? "der Pipeline" : row.source === "habit" ? "den Haken des Habits" : "der YouTube-Liste"}.`);
      const day = (a.tag as string | undefined) ?? undefined;
      const note = String(a.notiz ?? "").trim();
      if (row.kind === "zahl") {
        if (typeof a.wert !== "number" || !Number.isFinite(a.wert)) throw new ToolError("Bei diesem Ziel braucht es einen wert (neuer Stand).");
        await addEntry(id, { value: Math.round(a.wert * 100) / 100, note, day });
        return `Neuer Stand bei „${row.title}“: ${a.wert} ${row.unit}`.trim();
      }
      if (row.kind === "zaehler") {
        const value = typeof a.wert === "number" ? a.wert : (Number(row.current_value) || 0) + (typeof a.schritt === "number" ? a.schritt : 1);
        await addEntry(id, { value: Math.max(0, Math.round(value * 100) / 100), note, day });
        return `„${row.title}“ steht jetzt bei ${value}${row.unit ? ` ${row.unit}` : ""}`;
      }
      if (row.kind === "woche") {
        const step = typeof a.schritt === "number" ? a.schritt : 1;
        await addEntry(id, { delta: step, note, day });
        return `„${row.title}“: +${step} ${row.unit} eingetragen`.trim();
      }
      throw new ToolError(`„${row.title}“ ist ein ${row.kind === "janein" ? "Ja/Nein-Ziel" : "Meilenstein-Ziel"}, das hakt ${PROFIL.name} im OS ab.`);
    },
  },
  entscheidungen_lesen: {
    description:
      `Liest ${PROFIL.genitiv} Entscheidungs-Inbox: Karten in „Freigabe nötig“ mit Frage oder Stand von Claude, ob die Session blockiert wartet, ob ${PROFIL.name} wirklich entscheiden muss (braucht_dich) oder nur fertige Arbeit ansehen soll, Link zur Session. Zurückgestellte nur mit alle=true.`,
    input: z.object({ alle: z.boolean().optional() }),
    annotations: read("Entscheidungen lesen"),
    run: async (a) =>
      (await listDecisions(!!a.alle)).map((d) => ({
        id: d.taskId,
        titel: d.title,
        frage: d.question || undefined,
        stand: d.stand || undefined,
        blockiert: d.blocked,
        braucht_dich: d.needsYou,
        wartet_seit: d.waitingSince,
        projekt: d.project,
        link: d.link || undefined,
        zurueckgestellt_bis: d.snoozedUntil ?? undefined,
      })),
  },
  entscheidung_beantworten: {
    description:
      `Beantwortet eine Karte aus der Entscheidungs-Inbox. Die Antwort wird mit Datum an die Notiz der Karte gehängt. Danach: erledigt (abhaken), nachtschicht (Claude arbeitet nachts mit der Antwort weiter), heute (${PROFIL.name} macht es selbst) oder spaeter (bis zum nächsten Entscheidungsfenster zurückstellen).`,
    input: z.object({
      id: ID,
      antwort: z.string().optional().describe(`${PROFIL.genitiv} Antwort oder Entscheidung`),
      danach: z.enum(["erledigt", "nachtschicht", "heute", "spaeter"]),
    }),
    annotations: write("Entscheidung beantworten"),
    run: async (a) => {
      const id = a.id as number;
      const t = await taskDetail(id);
      const antwort = String(a.antwort ?? "").trim();
      if (antwort) {
        const note = `${t.notiz ? `${t.notiz}\n\n` : ""}Antwort von ${PROFIL.name} (${todayISO()}): ${antwort}`;
        await db().query("UPDATE tasks SET notes = $2, updated_at = now() WHERE id = $1", [id, note.slice(0, 20000)]);
      }
      if (a.danach === "spaeter") {
        const until = (await nextWindow())?.at ?? new Date(Date.now() + 3 * 3600_000);
        await db().query("UPDATE tasks SET snoozed_until = $2 WHERE id = $1", [id, until]);
        return `Karte ${id} zurückgestellt bis ${until.toISOString()}.`;
      }
      const col = await columnFor(a.danach as string);
      await moveTask(id, col);
      return `Karte ${id} („${t.titel}“) steht jetzt in ${col.name}.${antwort ? " Antwort in der Notiz." : ""}`;
    },
  },
  sessions_lesen: {
    description: `Liest ${PROFIL.genitiv} letzte Claude-Code-Sessions vom Mac: Titel, Zustand (läuft, wartet, fertig), Stand, was Claude braucht, Link.`,
    input: z.object({ anzahl: z.number().int().min(1).max(60).optional() }),
    annotations: read("Sessions lesen"),
    run: async (a) =>
      (await listSessions((a.anzahl as number) ?? 20))
        .filter((s) => !s.scheduledTask)
        .map((s) => ({
          titel: s.title,
          zustand: s.status,
          stand: s.stand || undefined,
          braucht: s.needsAction || undefined,
          karte: s.taskId ?? undefined,
          zuletzt: s.lastEventAt,
          link: s.link || undefined,
        })),
  },
  notizen_suchen: {
    description: `Sucht in ${PROFIL.genitiv} Notizen im OS (auch Meeting-Notizen). Mit id eine Notiz komplett als Markdown.`,
    input: z.object({ suche: z.string().optional(), tag: z.string().optional(), id: ID.optional() }),
    annotations: read("Notizen suchen"),
    run: async (a) => {
      if (a.id) {
        const n = await getNote(a.id as number, { ohneGesperrte: true });
        if (!n) throw new ToolError(`Notiz ${a.id} gibt es nicht`);
        return { id: n.id, titel: n.title, tags: n.tags, markdown: noteMarkdown(n) };
      }
      const notes = await listNotes({ folder: "alle", q: (a.suche as string) ?? "", tag: a.tag as string | undefined, limit: 30, ohneGesperrte: true });
      return notes.map((n) => ({ id: n.id, titel: n.title, tags: n.tags, vorschau: n.preview, geaendert: n.updatedAt }));
    },
  },
  notiz_ins_vault: {
    description: `Legt eine Notiz in den Ordner 01 Inbox des Vaults. Der Mac holt sie nach der nächsten Claude-Antwort ab.`,
    input: z.object({ titel: z.string().min(1), inhalt: z.string().min(1).describe("Markdown") }),
    annotations: write("Notiz ins Vault"),
    run: async (a) => {
      const id = await addVaultNote(a.titel as string, a.inhalt as string, "connector");
      return `Notiz ${id} gespeichert, sie landet beim nächsten Abgleich vom Mac in 01 Inbox.`;
    },
  },
};

function toolList() {
  return Object.entries(TOOLS).map(([name, t]) => {
    const schema = z.toJSONSchema(t.input, { io: "input" }) as Record<string, unknown>;
    delete schema.$schema;
    return { name, title: t.annotations.title, description: t.description, inputSchema: schema, annotations: t.annotations };
  });
}

async function callTool(name: string, args: unknown) {
  const t = TOOLS[name];
  if (!t) throw new RpcError(-32602, `Unbekanntes Werkzeug ${name}`);
  const parsed = t.input.safeParse(args ?? {});
  const text = (s: string, isError = false) => ({ content: [{ type: "text", text: s }], isError });
  if (!parsed.success) return text(`Eingabe ungültig: ${parsed.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).join("; ")}`, true);
  try {
    const out = await t.run(parsed.data as Record<string, unknown>);
    return text(typeof out === "string" ? out : JSON.stringify(out));
  } catch (err) {
    if (err instanceof ToolError || err instanceof Error) return text(err.message, true);
    throw err;
  }
}

// ---------- JSON-RPC ----------

class RpcError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}

type RpcMessage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

async function dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
  switch (method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "mein-os", title: `${PROFIL.os}`, version: "1.0.0" },
        instructions: INSTRUCTIONS,
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return { tools: toolList() };
    case "tools/call":
      return callTool(String(params.name ?? ""), params.arguments);
    default:
      throw new RpcError(-32601, `Methode ${method} gibt es nicht`);
  }
}

// Eine Nachricht verarbeiten. Benachrichtigungen und Antworten des Clients bekommen keine Antwort (null).
export async function handleRpc(msg: RpcMessage): Promise<unknown | null> {
  const isRequest = msg && typeof msg === "object" && typeof msg.method === "string" && msg.id !== undefined && msg.id !== null;
  if (!isRequest) {
    if (msg && typeof msg === "object" && (typeof msg.method === "string" || "result" in msg || "error" in msg)) return null;
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Ungültige Anfrage" } };
  }
  try {
    const result = await dispatch(msg.method!, (msg.params ?? {}) as Record<string, unknown>);
    return { jsonrpc: "2.0", id: msg.id, result };
  } catch (err) {
    if (err instanceof RpcError) return { jsonrpc: "2.0", id: msg.id, error: { code: err.code, message: err.message } };
    console.error("[mcp]", err);
    return { jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: "Interner Fehler" } };
  }
}
