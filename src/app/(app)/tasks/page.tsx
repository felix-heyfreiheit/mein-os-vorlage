import type { Metadata } from "next";
import { PlanBoard } from "@/components/fokus/PlanBoard";
import { TasksView } from "@/components/tasks/TasksView";
import { ViewSwitch } from "@/components/tasks/ViewSwitch";
import { db } from "@/lib/db";
import { planRange } from "@/lib/fokus-plan";
import { claudeColumnHint } from "@/lib/auftraege";
import { listAreas, listColumns, listProjectRefs, listTasks } from "@/lib/data";
import { addDays, todayISO } from "@/lib/format";
import { nightSettings, nightStall, stallText } from "@/lib/nachtschicht";
import { videoRefs } from "@/lib/youtube";
import { weekStart } from "@/lib/zeit";

export const metadata: Metadata = { title: "Tasks" };
export const dynamic = "force-dynamic";

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const sp = await searchParams;
  // Ohne Angabe öffnet „Planen“. Ein Link auf eine einzelne Karte (?task=) zeigt weiter das Kanban.
  const planen = sp.ansicht === "planen" || (sp.ansicht === undefined && sp.task === undefined);
  if (planen) return <PlanView woche={typeof sp.woche === "string" ? sp.woche : null} />;
  const [columns, tasks, areas, projects, night, videos, stall, claudeHint] = await Promise.all([
    listColumns(),
    listTasks(),
    listAreas(),
    listProjectRefs(),
    nightSettings(),
    videoRefs(),
    nightStall().catch(() => null),
    claudeColumnHint().catch(() => null),
  ]);
  const taskParam = Number(Array.isArray(sp.task) ? sp.task[0] : sp.task);
  return (
    <TasksView
      initialColumns={columns}
      initialTasks={tasks}
      areas={areas}
      projects={projects}
      videos={videos}
      initialView={sp.ansicht === "tabelle" ? "tabelle" : "kanban"}
      initialTaskId={Number.isInteger(taskParam) && taskParam > 0 ? taskParam : null}
      today={todayISO()}
      nightTime={night.on ? night.time : null}
      nightStall={stall ? stallText(stall) : null}
      claudeHint={claudeHint}
    />
  );
}

async function inboxColumn(): Promise<number> {
  const { rows } = await db().query("SELECT id FROM board_columns ORDER BY (role = 'inbox') DESC, position, id LIMIT 1");
  return rows[0].id as number;
}

// Ansicht „Planen“ (23.11.2026, vorher unter Fokus): Woche Mo bis So plus „Offen“.
// Was Claude gehört (Bei Claude, Nachtschicht, Freigabe), steht hier nicht, nur im Kanban.
async function PlanView({ woche }: { woche: string | null }) {
  const today = todayISO();
  // Endloser Streifen (27.11.2026): eine Woche zurück, vier nach vorn, der Rest lädt beim Scrollen.
  // ?woche= bleibt als Sprungziel (alte Links), sonst steht heute vorn.
  const jump = woche && /^\d{4}-\d{2}-\d{2}$/.test(woche) ? weekStart(woche) : null;
  const start = weekStart(jump ?? today);
  const [plan, inbox, areas, projects, columns] = await Promise.all([
    planRange(addDays(start, -7), addDays(start, 27)),
    inboxColumn(),
    listAreas(),
    listProjectRefs(),
    listColumns(),
  ]);
  return (
    <>
      <header className="os-header">
        <div>
          <div className="os-kicker">Planen<span className="os-hide-touch"> · ⌘D über einer Karte schiebt sie einen Tag weiter</span></div>
          <h1 className="os-title">Tasks</h1>
        </div>
        <div className="os-header-tools">
          <ViewSwitch view="planen" />
        </div>
      </header>
      <PlanBoard plan={plan} today={today} focus={jump ?? today} inboxColumn={inbox} projects={projects} areas={areas} columns={columns} />
    </>
  );
}
