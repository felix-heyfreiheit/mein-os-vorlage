import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Crumb } from "@/components/BackNav";
import { PageHeader } from "@/components/PageHeader";
import { VideoDetail } from "@/components/youtube/VideoDetail";
import { getVideo, videoSessions, videoTasks } from "@/lib/youtube";
import { PHASE_LABEL, videoName } from "@/lib/youtube-shared";

export const metadata: Metadata = { title: "Video" };
export const dynamic = "force-dynamic";

export default async function VideoPage({ params }: PageProps<"/youtube/[id]">) {
  const { id: raw } = await params;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const video = await getVideo(id);
  if (!video) notFound();
  const [tasks, sessions] = await Promise.all([videoTasks(id), videoSessions(id)]);
  const kicker = [video.nummer != null ? `Video ${String(video.nummer).padStart(2, "0")}` : "Video", PHASE_LABEL[video.phase]].join(" · ");
  return (
    <>
      <Crumb label={videoName(video)} />
      <PageHeader kicker={kicker} title={video.titel || video.arbeitstitel || "Ohne Titel"} />
      <VideoDetail key={video.id} video={video} tasks={tasks} sessions={sessions} />
    </>
  );
}
