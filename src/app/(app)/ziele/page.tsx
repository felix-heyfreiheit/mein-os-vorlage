import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { NewObjectiveButton, ZieleView } from "@/components/ziele/ZieleView";
import { listAreas } from "@/lib/data";
import { todayISO } from "@/lib/format";
import { listObjectives } from "@/lib/ziele";

export const metadata: Metadata = { title: "Ziele" };
export const dynamic = "force-dynamic";

export default async function ZielePage() {
  const today = todayISO();
  const [objectives, areas] = await Promise.all([listObjectives(today), listAreas()]);
  const active = objectives.filter((o) => !o.doneAt && !o.archivedAt).length;
  const kicker = active === 0 ? "Objectives und Key Results" : active === 1 ? "1 Objective in Arbeit" : `${active} Objectives in Arbeit`;

  return (
    <>
      <PageHeader kicker={kicker} title="Ziele" tools={<NewObjectiveButton areas={areas} today={today} />} />
      <ZieleView objectives={objectives} areas={areas} today={today} />
    </>
  );
}
