import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Crumb } from "@/components/BackNav";
import { ProjectDetail } from "@/components/projects/ProjectDetail";
import { getProject, listAreas, listColumns, listProjectRefs, listTasks } from "@/lib/data";
import { todayISO } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/projekte/[id]">): Promise<Metadata> {
  const id = Number((await params).id);
  const p = Number.isInteger(id) ? await getProject(id) : null;
  return { title: p?.title ?? "Projekt" };
}

export default async function ProjektPage({ params }: PageProps<"/projekte/[id]">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const project = await getProject(id);
  if (!project) notFound();
  const [tasks, columns, areas, projects] = await Promise.all([
    listTasks("t.project_id = $1", [id]),
    listColumns(),
    listAreas(),
    listProjectRefs(),
  ]);
  return (
    <>
      <Crumb label={project.title} />
      <ProjectDetail project={project} tasks={tasks} columns={columns} areas={areas} projects={projects} today={todayISO()} />
    </>
  );
}
