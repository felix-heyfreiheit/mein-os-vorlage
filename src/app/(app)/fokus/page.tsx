import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FocusList, FocusStart, FocusToday } from "@/components/fokus/Fokus";
import { FocusScreen } from "@/components/fokus/FocusScreen";
import { FocusLog, type LogEvent, type LogTask } from "@/components/fokus/FocusLog";
import { loadKalender } from "@/lib/kalender-data";
import { addDays } from "@/lib/format";
import { weekStart } from "@/lib/zeit";
import { ThemeToggle } from "@/components/ThemeToggle";
import { dur } from "@/lib/dauer";
import { openTasks } from "@/lib/assistant-data";
import { db } from "@/lib/db";
import { colorKey, colorStyle } from "@/lib/farben";
import { currentFocus, focusToday, focusWeek, sessionsBetween } from "@/lib/focus";
import { focusQueue, planTask, type PlanTask } from "@/lib/fokus-plan";
import { todayISO } from "@/lib/format";
import { dayParts } from "@/lib/zeit";

export const metadata: Metadata = { title: "Fokus" };
export const dynamic = "force-dynamic";

// Planen ist seit 23.11.2026 eine Ansicht der Tasks-Seite , hier bleiben Fokus (Timer) und Auswertung
type Tab = "fokus" | "zeiten" | "loggen";

function Tabs({ tab, kicker }: { tab: Tab; kicker: string }) {
  const item = (t: Tab, label: string) => (
    <Link href={t === "fokus" ? "/fokus" : `/fokus?tab=${t}`} aria-current={tab === t ? "page" : undefined}>
      {label}
    </Link>
  );
  return (
    <header className="os-fx-top">
      <nav className="os-seg" aria-label="Fokus-Ansicht">
        {item("fokus", "Fokus")}
        {item("loggen", "Zeit loggen")}
        {item("zeiten", "Auswertung")}
      </nav>
      <div className="os-fx-top-right">
        <span className="os-kicker" style={{ margin: 0 }}>{kicker}</span>
        <ThemeToggle />
      </div>
    </header>
  );
}

// Letzte Wiedereinstiegs-Notiz je Aufgabe und Projekt
async function lastNotes(): Promise<Record<string, string>> {
  const { rows } = await db().query(
    `SELECT DISTINCT ON (coalesce('t' || task_id, 'p' || project_id)) coalesce('t' || task_id, 'p' || project_id) AS k, note
     FROM focus_sessions WHERE note <> '' AND (task_id IS NOT NULL OR project_id IS NOT NULL)
     ORDER BY coalesce('t' || task_id, 'p' || project_id), ended_at DESC NULLS LAST`,
  );
  return Object.fromEntries(rows.map((r) => [r.k as string, r.note as string]));
}

// Aufgaben zum Zuordnen: offene und in den letzten 30 Tagen erledigte (aufgenommen, abgehakt, aber Zeit nie gestartet)
async function logTasks(): Promise<LogTask[]> {
  const { rows } = await db().query(
    `SELECT t.id, t.title, p.title AS project, coalesce(p.color, a.color) AS color, c.role = 'done' AS done
     FROM tasks t JOIN board_columns c ON c.id = t.column_id
     LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN areas a ON a.id = t.area_id
     WHERE c.role IS DISTINCT FROM 'done' OR t.completed_at > now() - interval '30 days'
     ORDER BY (c.role = 'done'), coalesce(t.completed_at, t.created_at) DESC LIMIT 400`,
  );
  return rows.map((r) => ({ id: r.id as number, title: r.title as string, project: r.project as string | null, color: r.color as string | null, done: !!r.done }));
}

async function activeProjects() {
  const { rows } = await db().query("SELECT id, title FROM projects WHERE status = 'aktiv' ORDER BY position, id");
  return rows.map((r) => ({ id: r.id as number, title: r.title as string }));
}

export default async function FokusPage({ searchParams }: PageProps<"/fokus">) {
  const sp = await searchParams;
  if (sp.tab === "planen") redirect(typeof sp.woche === "string" ? `/tasks?ansicht=planen&woche=${encodeURIComponent(sp.woche)}` : "/tasks?ansicht=planen");
  const tab: Tab = sp.tab === "zeiten" ? "zeiten" : sp.tab === "loggen" ? "loggen" : "fokus";
  const presetTask = typeof sp.task === "string" && /^\d+$/.test(sp.task) ? Number(sp.task) : null;
  const today = todayISO();
  const week = await focusWeek(today);
  const kicker = `Heute ${dur(week.today)} · Woche ${dur(week.total)}`;

  if (tab === "loggen") {
    // Nachträglich Fokuszeit eintragen: Woche wie im Kalender, Blöcke ziehen (27.11.2026)
    const woche = typeof sp.woche === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.woche) ? weekStart(sp.woche) : weekStart(today);
    const [sessions, tasks, projects, kal] = await Promise.all([
      sessionsBetween(addDays(woche, -1), addDays(woche, 8)),
      logTasks(),
      activeProjects(),
      loadKalender(woche, addDays(woche, 6), false),
    ]);
    const events: LogEvent[] =
      kal.state === "ok"
        ? kal.events.filter((e) => !e.allDay && !e.busyOnly && !e.person).map((e) => ({ id: e.id, title: e.title, start: e.start, end: e.end }))
        : [];
    return (
      <>
        <Tabs tab={tab} kicker={kicker} />
        <FocusLog
          key={woche}
          week={woche}
          today={today}
          sessions={sessions
            .filter((x) => x.endedAt)
            .map((x) => ({ id: x.id, title: x.title, taskId: x.taskId, projectId: x.projectId, start: x.startedAt, end: x.endedAt as string, color: x.projectColor ?? x.areaColor, label: x.projectTitle ?? x.areaName, note: x.note }))}
          running={sessions.find((x) => !x.endedAt)?.startedAt ?? null}
          tasks={tasks}
          projects={projects}
          events={events}
          calendarNote={kal.state === "ok" ? null : kal.state === "aus" ? "Google Kalender ist nicht verbunden." : kal.problem}
        />
      </>
    );
  }

  if (tab === "zeiten") {
    const [todayItems, tasks, projects, notes] = await Promise.all([focusToday(), openTasks(200), activeProjects(), lastNotes()]);
    const maxDay = Math.max(3600, ...week.days.map((d) => d.seconds));
    const maxProject = Math.max(1, ...week.projects.map((x) => x.seconds));
    return (
      <>
        <Tabs tab={tab} kicker={kicker} />
        <div className="os-row">
          <div style={{ flex: "3 1 440px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
            <FocusToday items={todayItems} today={week.today} />
            <FocusList sessions={week.sessions} tasks={tasks.map((t) => ({ id: t.id, title: t.titel }))} projects={projects} today={today} />
          </div>

          <section className="os-card" style={{ flex: "2 1 300px" }} aria-labelledby="focus-week">
            <div className="os-card-head">
              <h2 id="focus-week" className="os-card-title">Woche</h2>
              <span className="os-tile-count">{dur(week.total)}</span>
            </div>
            <div className="os-focus-days" aria-label="Fokuszeit pro Tag">
              {week.days.map((d) => (
                <div key={d.iso} className={`os-focus-day${d.iso === today ? " is-today" : ""}`} title={`${dayParts(d.iso).long}: ${dur(d.seconds)}`}>
                  <span className="os-focus-day-bar"><span style={{ height: `${(d.seconds / maxDay) * 100}%` }} /></span>
                  <span className="os-focus-day-label">{dayParts(d.iso).weekday}</span>
                  <span className="os-focus-day-val">{d.seconds ? dur(d.seconds).replace(" min", "m").replace(" h", "h") : "·"}</span>
                </div>
              ))}
            </div>
            <h3 className="os-section-title" style={{ marginTop: 8 }}>Nach Projekt</h3>
            {week.projects.length === 0 ? (
              <p className="os-card-meta" style={{ margin: 0 }}>Noch nichts gemessen.</p>
            ) : (
              <ul className="os-list" style={{ gap: 12 }}>
                {week.projects.map((x) => (
                  <li key={x.title} className="os-focus-proj">
                    <span className="os-focus-proj-head">
                      <span className="os-col-dot" data-color={colorKey(x.color) ?? "grau"} style={colorStyle(x.color)} />
                      <span className="os-tile-text">{x.title}</span>
                      <span className="os-mini-pct">{dur(x.seconds)}</span>
                    </span>
                    <span className="os-progress" data-color={colorKey(x.color) ?? "grau"} style={colorStyle(x.color)}>
                      <span style={{ width: `${(x.seconds / maxProject) * 100}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <FocusStart tasks={tasks.map((t) => ({ id: t.id, title: t.titel, project: t.projekt }))} projects={projects} notes={notes} compact />
      </>
    );
  }

  // Startscreen: läuft ein Timer, zeigt er den. Sonst die wichtigste Aufgabe für heute (höchste Prio).
  const [cur, queue, notes] = await Promise.all([currentFocus(), focusQueue(8), lastNotes()]);
  const runningTask = cur?.running && cur.taskId ? cur.taskId : null;
  // Aufgaben, die nicht in der Liste für heute stehen (per Link übergeben oder läuft gerade), nachladen
  const extraIds = [runningTask, presetTask].filter((x): x is number => !!x && !queue.some((t) => t.id === x));
  const extras = (await Promise.all(extraIds.map(planTask))).filter((t): t is PlanTask => !!t && !t.done);
  const all = [...extras, ...queue];
  const initial = presetTask ?? runningTask ?? all[0]?.id ?? null;
  const free =
    cur?.running && !cur.taskId
      ? { title: cur.title, total: cur.total, startedAt: cur.startedAt, color: cur.projectColor ?? cur.areaColor, label: cur.projectTitle ?? cur.areaName }
      : null;
  const needsStart = !all.length && !free;
  const [tasks, projects] = needsStart ? await Promise.all([openTasks(200), activeProjects()]) : [[], []];

  return (
    <>
      <Tabs tab={tab} kicker={kicker} />
      <FocusScreen key={`${initial ?? "leer"}`} tasks={all} initial={initial} notes={notes} today={today} free={free} />
      {needsStart && (
        <FocusStart tasks={tasks.map((t) => ({ id: t.id, title: t.titel, project: t.projekt }))} projects={projects} notes={notes} compact />
      )}
    </>
  );
}
