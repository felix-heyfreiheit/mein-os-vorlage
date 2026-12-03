import type { Metadata } from "next";
import { ProjectsView } from "@/components/projects/ProjectsView";
import { listAreas, listProjects } from "@/lib/data";

export const metadata: Metadata = { title: "Projekte" };
export const dynamic = "force-dynamic";

export default async function ProjektePage() {
  const [projects, areas] = await Promise.all([listProjects(), listAreas()]);
  return <ProjectsView projects={projects} areas={areas} />;
}
