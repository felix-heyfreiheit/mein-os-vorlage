import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { YoutubeView } from "@/components/youtube/YoutubeView";
import { todayISO } from "@/lib/format";
import { listVideos, statsState, youtubeGoal } from "@/lib/youtube";

export const metadata: Metadata = { title: "YouTube" };
export const dynamic = "force-dynamic";

const VIEWS = ["kanban", "tabelle", "kalender", "rhythmus"] as const;

export default async function YoutubePage({ searchParams }: PageProps<"/youtube">) {
  const sp = await searchParams;
  const [videos, goal, state] = await Promise.all([listVideos(), youtubeGoal(), statsState()]);
  const view = VIEWS.find((v) => v === sp.ansicht) ?? "kanban";
  const live = videos.filter((v) => v.veroeffentlicht).length;
  const ideen = videos.filter((v) => v.phase === "idee").length;
  const arbeit = videos.length - live - ideen;
  const kicker = [
    `${live} veröffentlicht`,
    arbeit > 0 ? `${arbeit} in Arbeit` : "",
    ideen > 0 ? `${ideen} ${ideen === 1 ? "Idee" : "Ideen"}` : "",
    state ? `Zahlen vom ${new Date(state.stand).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" })}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <PageHeader kicker={kicker} title="YouTube" />
      <YoutubeView videos={videos} initialView={view} today={todayISO()} goal={goal} />
    </>
  );
}
