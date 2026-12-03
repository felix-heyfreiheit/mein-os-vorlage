import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Crumb } from "@/components/BackNav";
import { PageHeader } from "@/components/PageHeader";
import { ObjectiveDetail } from "@/components/ziele/ZieleView";
import { listAreas } from "@/lib/data";
import { todayISO } from "@/lib/format";
import { listHabits } from "@/lib/habits";
import { listObjectives } from "@/lib/ziele";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/ziele/[id]">): Promise<Metadata> {
  const id = Number((await params).id);
  const o = Number.isInteger(id) ? (await listObjectives()).find((x) => x.id === id) : null;
  return { title: o?.title ?? "Objective" };
}

// Seite eines Objectives: Fortschritt, Warum und die Key Results als eigene Karten (20.11.2026)
export default async function ObjectivePage({ params }: PageProps<"/ziele/[id]">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const today = todayISO();
  const [objectives, areas, habits] = await Promise.all([listObjectives(today), listAreas(), listHabits(today).catch(() => [])]);
  const objective = objectives.find((o) => o.id === id);
  if (!objective) notFound();
  return (
    <>
      <Crumb label={objective.title} />
      <PageHeader kicker="Objective" title={objective.title} />
      <ObjectiveDetail objective={objective} objectives={objectives} areas={areas} habits={habits.map((h) => ({ id: h.id, title: h.title }))} today={today} />
    </>
  );
}
