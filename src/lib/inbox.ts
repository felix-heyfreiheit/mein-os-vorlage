import "server-only";
import { deepLink } from "./claude-sessions";
import { db } from "./db";

// Entscheidungs-Inbox. Grundlage sind die Karten in „Freigabe nötig“. Als Entscheidung zählt nur, was du
// wirklich braucht (10.11.2026): Claude wartet mitten in der Arbeit, hat eine konkrete Rückfrage
// (needs_action), oder die Nachtschicht meldet „braucht dich“ und du hast seitdem nicht im Chat weitergemacht.
// Alles andere ist fertige Arbeit „zum Ansehen“: steht in der Inbox darunter, zählt aber nicht und löst keinen Push aus.
// Liegende Pipeline-Deals sind Erinnerungen und gehören auf die Pipeline-Seite, nicht hierher.

export type Decision = {
  taskId: number;
  title: string;
  question: string; // was Claude braucht (needs_action), sonst der Stand
  stand: string;
  blocked: boolean; // Claude wartet mitten in der Arbeit (Rückfrage oder Freigabe)
  needsYou: boolean; // echte Entscheidung: blockiert, Rückfrage oder Nachtschicht braucht dich
  waitingSince: string;
  link: string; // Direktlink in die Session
  project: string | null;
  projectColor: string | null;
  snoozedUntil: string | null;
};

export async function listDecisions(includeSnoozed = false): Promise<Decision[]> {
  const { rows } = await db().query(
    `SELECT t.id, t.title, t.stand, t.session_url, coalesce(t.stand_at, t.updated_at) AS since, t.snoozed_until,
            p.title AS project, p.color AS project_color,
            s.status AS session_status, s.needs_action, s.local_session_id, s.last_event_at,
            n.status AS night_status, n.ended_at AS night_at, n.details AS night_details
     FROM tasks t
     JOIN board_columns c ON c.id = t.column_id AND c.role = 'review'
     LEFT JOIN projects p ON p.id = t.project_id
     LEFT JOIN LATERAL (
       SELECT status, needs_action, local_session_id, last_event_at FROM claude_sessions WHERE task_id = t.id ORDER BY last_event_at DESC LIMIT 1
     ) s ON true
     LEFT JOIN LATERAL (
       -- letztes Ergebnis aus der Nachtschicht oder aus einem Auftrag über die Spalte „Bei Claude“
       SELECT status, ended_at, details FROM (
         SELECT status, ended_at, details FROM night_items WHERE task_id = t.id AND status <> 'laeuft'
         UNION ALL
         SELECT status, ended_at, details FROM claude_jobs WHERE task_id = t.id AND status NOT IN ('wartet', 'laeuft')
       ) x ORDER BY ended_at DESC NULLS LAST LIMIT 1
     ) n ON true
     WHERE $1 OR t.snoozed_until IS NULL OR t.snoozed_until <= now()
     ORDER BY (s.status = 'wartet') DESC NULLS LAST, coalesce(t.stand_at, t.updated_at) ASC`,
    [includeSnoozed],
  );
  const list = rows.map((r) => {
    const blocked = r.session_status === "wartet";
    // Nachtschicht oder Auftrag „braucht dich“ gilt, bis du im Chat weitermachst (dann zählt wieder needs_action der Session)
    const nightNeeds =
      r.night_status === "braucht_dich" && (!r.last_event_at || (r.night_at && (r.night_at as Date) >= new Date((r.last_event_at as Date).getTime() - 5 * 60_000)));
    const d = r.night_details as { arbeit?: { offene_fragen?: string[] }; pruefung?: { hinweis?: string } } | null;
    const nightQuestion = nightNeeds ? d?.arbeit?.offene_fragen?.[0] || d?.pruefung?.hinweis || "" : "";
    const question = (r.needs_action as string) || nightQuestion;
    return { r, blocked, question, needsYou: blocked || !!(r.needs_action as string) || nightNeeds };
  });
  list.sort((a, b) => Number(b.needsYou) - Number(a.needsYou) || Number(b.blocked) - Number(a.blocked));
  return list.map(({ r, blocked, question, needsYou }) => ({
    taskId: r.id,
    title: r.title,
    question,
    stand: r.stand ?? "",
    blocked,
    needsYou,
    waitingSince: (r.since as Date).toISOString(),
    link: r.session_url || deepLink(r.local_session_id ?? null),
    project: r.project,
    projectColor: r.project_color,
    snoozedUntil: r.snoozed_until ? (r.snoozed_until as Date).toISOString() : null,
  }));
}

// Zahl am Menüpunkt, am App-Symbol und im Morgen-Push: nur echte Entscheidungen
export async function decisionCount(): Promise<number> {
  return (await listDecisions()).filter((d) => d.needsYou).length;
}
