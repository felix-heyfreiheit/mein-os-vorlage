import "server-only";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { CLAUDE_MODEL, PROFIL_KONTEXT, claudeClient, claudeErrorText } from "./claude";
import { db } from "./db";
import { focusWeek } from "./focus";
import { addDays, todayISO } from "./format";
import { loadKalender } from "./kalender-data";
import { getSetting, setSetting } from "./settings";
import { eventTimeLabel, fromZoned as fromDay, weekStart, zoned } from "./zeit";
import { PROFIL } from "@/profil";

// Wochenrückblick: Sonntagabend sammelt das OS die Woche (Board, Fokus, Claude, Kalender) und Claude schreibt
// drei Sätze, eine Frage und einen Entwurf für die nächste Woche. Ein Aufruf pro Woche.
// Journal und Wochenreflexion liegen seit 29.11.2026 im Tresor: Claude bekommt daraus nichts, auch keine Energie.

export type ReviewPrefs = { on: boolean; time: string }; // immer sonntags, Uhrzeit in TZ
const DEFAULT_PREFS: ReviewPrefs = { on: true, time: "19:00" };

export async function reviewPrefs(): Promise<ReviewPrefs> {
  return { ...DEFAULT_PREFS, ...(await getSetting<Partial<ReviewPrefs>>("rueckblick", {})) };
}

export async function saveReviewPrefs(p: ReviewPrefs): Promise<void> {
  await setSetting("rueckblick", p);
}

export type ReviewTermin = { title: string; day: string; label: string };

export type ReviewFacts = {
  weekStart: string; // Montag
  weekEnd: string; // Sonntag
  until: string; // Zeitpunkt der Erhebung (ISO), bei „Jetzt schreiben“ mitten in der Woche
  done: { id: number; title: string; project: string | null }[];
  focus: { total: number; days: { iso: string; seconds: number }[]; projects: { title: string; color: string | null; seconds: number }[] };
  sessions: { title: string; status: string; stand: string; folder: string }[];
  night: { taskId: number | null; title: string; status: string; summary: string }[];
  termine: { state: "ok" | "aus" | "fehler"; items: ReviewTermin[] };
  next: { termine: ReviewTermin[]; tasks: { id: number; title: string; due: string | null; priority: number; project: string | null }[] };
  training: null; // kommt mit dem Baustein Gesundheit
};

export type ReviewText = {
  saetze: string[];
  fragen: string[];
  naechste_woche: { schwerpunkt: string; punkte: { titel: string; warum: string }[] };
};

export type Review = {
  id: number;
  weekStart: string;
  facts: ReviewFacts;
  text: ReviewText | null;
  error: string;
  answers: string[];
  answeredAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const folder = (cwd: string) => cwd.split("/").filter(Boolean).slice(-1)[0] ?? "";

function termine(events: { title: string; start: string; end: string; allDay: boolean; response?: string }[]): ReviewTermin[] {
  return events
    .filter((e) => e.response !== "declined")
    .slice(0, 60)
    .map((e) => ({ title: e.title || "Ohne Titel", day: e.allDay ? e.start : zoned(new Date(e.start)).date, label: eventTimeLabel(e) }));
}

// Alles, was in der Woche passiert ist. Bewusst nur echte Daten, leere Listen bleiben leer.
export async function collectFacts(start: string, now = new Date()): Promise<ReviewFacts> {
  const end = addDays(start, 7);
  const nextEnd = addDays(start, 14);
  const [doneRows, week, sessionRows, nightRows, kal, nextKal, nextTasks] = await Promise.all([
    db().query(
      `SELECT t.id, t.title, p.title AS project FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
       WHERE t.completed_at >= $1 AND t.completed_at < $2 ORDER BY t.completed_at`,
      [fromDay(start), fromDay(end)],
    ),
    focusWeek(start),
    db().query(
      `SELECT title, status, stand, cwd FROM claude_sessions
       WHERE scheduled_task IS NULL AND last_event_at >= $1 AND started_at < $2 ORDER BY started_at LIMIT 80`,
      [fromDay(start), fromDay(end)],
    ),
    db().query(
      `SELECT i.task_id, i.title, i.status, i.summary FROM night_items i
       WHERE i.started_at >= $1 AND i.started_at < $2 ORDER BY i.started_at LIMIT 40`,
      [fromDay(start), fromDay(end)],
    ),
    loadKalender(start, addDays(start, 6), false),
    loadKalender(end, addDays(end, 6), false),
    db().query(
      `SELECT t.id, t.title, to_char(t.due_date, 'YYYY-MM-DD') AS due, t.priority, p.title AS project
       FROM tasks t LEFT JOIN projects p ON p.id = t.project_id
       WHERE t.completed_at IS NULL AND (t.due_date < $1 OR t.priority = 3)
       ORDER BY t.due_date NULLS LAST, t.priority DESC LIMIT 40`,
      [nextEnd],
    ),
  ]);
  return {
    weekStart: start,
    weekEnd: addDays(start, 6),
    until: now.toISOString(),
    done: doneRows.rows.map((r) => ({ id: r.id, title: r.title, project: r.project })),
    focus: { total: week.total, days: week.days, projects: week.projects },
    sessions: sessionRows.rows.map((r) => ({ title: r.title || "Ohne Titel", status: r.status, stand: (r.stand ?? "").slice(0, 400), folder: folder(r.cwd ?? "") })),
    night: nightRows.rows.map((r) => ({ taskId: r.task_id, title: r.title, status: r.status, summary: (r.summary ?? "").slice(0, 400) })),
    termine: { state: kal.state, items: kal.state === "ok" ? termine(kal.events) : [] },
    next: {
      termine: nextKal.state === "ok" ? termine(nextKal.events) : [],
      tasks: nextTasks.rows.map((r) => ({ id: r.id, title: r.title, due: r.due, priority: r.priority, project: r.project })),
    },
    training: null,
  };
}

const Text = z.object({
  saetze: z.array(z.string()).describe("Genau drei Sätze: was diese Woche vorangegangen ist. Konkret, mit Namen von Projekten und Aufgaben."),
  fragen: z.array(z.string()).describe(`Genau eine offene Frage an ${PROFIL.name}, die an einer Auffälligkeit in den Daten dieser Woche hängt`),
  naechste_woche: z.object({
    schwerpunkt: z.string().describe("Ein Satz: worauf die nächste Woche den Fokus legen könnte"),
    punkte: z.array(z.object({ titel: z.string(), warum: z.string().describe("Ein kurzer Satz, warum") })).describe("Drei bis fünf Punkte"),
  }),
});

const dur = (s: number) => `${Math.round(s / 60)} min`;

function factsForClaude(f: ReviewFacts) {
  return {
    woche: `${f.weekStart} bis ${f.weekEnd}`,
    stand: f.until,
    erledigt: f.done.map((d) => ({ titel: d.title, projekt: d.project })),
    fokus: { gesamt: dur(f.focus.total), pro_projekt: f.focus.projects.map((p) => ({ projekt: p.title, zeit: dur(p.seconds) })) },
    claude_sessions: f.sessions.map((s) => ({ titel: s.title, ordner: s.folder, stand: s.stand })),
    nachtschicht: f.night.map((n) => ({ titel: n.title, status: n.status, ergebnis: n.summary })),
    termine: f.termine.state === "ok" ? f.termine.items.map((t) => `${t.day} ${t.label}: ${t.title}`) : `Kalender ${f.termine.state === "aus" ? "nicht verbunden" : "nicht erreichbar"}`,
    training: "noch nicht angebunden",
    naechste_woche: {
      termine: f.next.termine.map((t) => `${t.day} ${t.label}: ${t.title}`),
      offen_faellig_oder_prio: f.next.tasks.map((t) => ({ titel: t.title, faellig: t.due, prio: t.priority, projekt: t.project })),
    },
  };
}

async function writeText(f: ReviewFacts): Promise<ReviewText> {
  const client = await claudeClient();
  const response = await client.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: 8000,
    output_config: { effort: "medium", format: zodOutputFormat(Text) },
    system: [
      { type: "text", text: PROFIL_KONTEXT },
      {
        type: "text",
        text: `Aufgabe jetzt: Schreib ${PROFIL.genitiv} Wochenrückblick aus den Daten der Woche.

Drei Sätze: Was ist vorangegangen? Nenne echte Projekte und Aufgaben aus den Daten. Fortschritt sichtbar machen, auch kleinen. Keine Zahl, die nicht in den Daten steht. Ist wenig erfasst, sag das ehrlich und kurz, statt etwas aufzublasen.

Eine Frage: ${PROFIL.name} beantwortet danach für sich selbst feste Fragen (Note der Woche, Highlights, Herausforderungen, Gelerntes, was anders laufen soll, drei Prioritäten). Diese Antworten siehst du nie. Frag also nicht danach. Deine eine Frage hängt an einer Auffälligkeit in den Daten: wohin die Zeit ging, was vorankam, was liegen blieb. Offen formuliert, keine Ja-Nein-Frage, kein Ratschlag.

Entwurf nächste Woche: Ein Schwerpunkt und drei bis fünf Punkte aus offenen, fälligen oder wichtigen Aufgaben und den Terminen der nächsten Woche. ${PROFIL.name} plant mit Quartalszielen, das hier ist nur ein Vorschlag. Keine neuen Vorhaben erfinden.`,
      },
    ],
    messages: [{ role: "user", content: `Daten der Woche (JSON):\n${JSON.stringify(factsForClaude(f))}` }],
  });
  const t = response.parsed_output;
  if (!t || !t.saetze.length) throw new Error("Claude hat keine verwertbare Antwort geliefert.");
  return {
    saetze: t.saetze.slice(0, 3),
    fragen: t.fragen.slice(0, 1),
    naechste_woche: { schwerpunkt: t.naechste_woche.schwerpunkt, punkte: t.naechste_woche.punkte.slice(0, 5) },
  };
}

type Row = {
  id: number;
  week_start: string;
  facts: ReviewFacts;
  text: ReviewText | null;
  error: string;
  answers: string[];
  answered_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

const SELECT = "SELECT id, to_char(week_start, 'YYYY-MM-DD') AS week_start, facts, text, error, answers, answered_at, created_at, updated_at FROM weekly_reviews";

function map(r: Row): Review {
  return {
    id: r.id,
    weekStart: r.week_start,
    facts: r.facts,
    text: r.text,
    error: r.error,
    answers: Array.isArray(r.answers) ? r.answers : [],
    answeredAt: r.answered_at?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function listReviews(): Promise<{ id: number; weekStart: string; ok: boolean }[]> {
  const { rows } = await db().query(
    "SELECT id, to_char(week_start, 'YYYY-MM-DD') AS week_start, text IS NOT NULL AS ok FROM weekly_reviews ORDER BY week_start DESC LIMIT 60",
  );
  return rows.map((r) => ({ id: r.id, weekStart: r.week_start, ok: r.ok }));
}

export async function getReview(week: string): Promise<Review | null> {
  const { rows } = await db().query<Row>(`${SELECT} WHERE week_start = $1`, [week]);
  return rows[0] ? map(rows[0]) : null;
}

// Rückblick für die Woche ab Montag start schreiben (oder neu schreiben). Antworten bleiben erhalten.
export async function generateReview(start: string, now = new Date()): Promise<{ ok: true; review: Review } | { ok: false; error: string }> {
  const facts = await collectFacts(start, now);
  let text: ReviewText | null = null;
  let error = "";
  try {
    text = await writeText(facts);
  } catch (err) {
    console.error("Rückblick:", err instanceof Error ? err.message : err);
    error = claudeErrorText(err);
  }
  const { rows } = await db().query<Row>(
    `INSERT INTO weekly_reviews (week_start, facts, text, error) VALUES ($1, $2, $3, $4)
     ON CONFLICT (week_start) DO UPDATE SET facts = EXCLUDED.facts, text = coalesce(EXCLUDED.text, weekly_reviews.text),
       error = EXCLUDED.error, updated_at = now()
     RETURNING id, to_char(week_start, 'YYYY-MM-DD') AS week_start, facts, text, error, answers, answered_at, created_at, updated_at`,
    [start, JSON.stringify(facts), text ? JSON.stringify(text) : null, error],
  );
  const review = map(rows[0]);
  return text ? { ok: true, review } : { ok: false, error };
}

export const currentWeek = (now = new Date()) => weekStart(todayISO(now));
export const isSunday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() === 0;

// Für das Wochenreview im Journal: Claudes Frage und Entwurf pro Woche (Claudes eigener Text, nichts aus dem Tresor)
export async function reviewHints(): Promise<{ weekStart: string; frage: string | null; draft: ReviewText["naechste_woche"] | null }[]> {
  const { rows } = await db().query(
    "SELECT to_char(week_start, 'YYYY-MM-DD') AS week_start, text FROM weekly_reviews WHERE text IS NOT NULL ORDER BY week_start DESC LIMIT 60",
  );
  return rows.map((r) => ({ weekStart: r.week_start, frage: (r.text as ReviewText).fragen?.[0] ?? null, draft: (r.text as ReviewText).naechste_woche ?? null }));
}
