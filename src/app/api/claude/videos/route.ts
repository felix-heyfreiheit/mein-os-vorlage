import { hookTokenValid } from "@/lib/claude-sessions";
import { createVideo, findVideo, getVideo, importStats, importVault, listVideos, updateVideo, type VideoPatch } from "@/lib/youtube";
import { PHASE_LABEL } from "@/lib/youtube-shared";

// YouTube-Studio für Claude-Sessions und den Sammler auf dem Server (gleicher Token wie die Hooks).
// Werkzeug: mein-os video … (hooks/mein-os). Nie etwas auf YouTube selbst, nur im OS.

const unauthorized = () => Response.json({ error: "Nicht erlaubt" }, { status: 401 });

export async function GET(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return unauthorized();
  const ref = new URL(request.url).searchParams.get("video");
  if (ref) {
    const id = await findVideo(ref);
    const v = id ? await getVideo(id) : null;
    if (!v) return Response.json({ error: "Video nicht gefunden" }, { status: 404 });
    return Response.json({ video: { ...v, phaseLabel: PHASE_LABEL[v.phase] }, url: `/youtube/${v.id}` });
  }
  const videos = await listVideos();
  return Response.json({
    videos: videos.map((v) => ({
      id: v.id,
      nummer: v.nummer,
      titel: v.titel || v.arbeitstitel,
      phase: v.phase,
      phaseLabel: PHASE_LABEL[v.phase],
      geplant: v.geplant,
      veroeffentlicht: v.veroeffentlicht,
      youtubeId: v.youtubeId,
      offeneAufgaben: v.offeneAufgaben,
    })),
  });
}

// Felder, die das Werkzeug setzen darf (Namen wie im Vault-Frontmatter)
function patchFrom(b: Record<string, unknown>): VideoPatch {
  const p: VideoPatch = {};
  const map: [string, keyof VideoPatch][] = [
    ["nummer", "nummer"],
    ["arbeitstitel", "arbeitstitel"],
    ["titel", "titel"],
    ["phase", "phase"],
    ["geplant", "geplant"],
    ["veroeffentlicht", "veroeffentlicht"],
    ["youtube_id", "youtubeId"],
    ["laenge", "laenge"],
    ["thema", "thema"],
    ["notizen", "notizen"],
    ["skript", "skript"],
    ["vault_pfad", "vaultPfad"],
  ];
  for (const [from, to] of map) if (from in b && b[from] !== undefined) Object.assign(p, { [to]: b[from] });
  return p;
}

export async function POST(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return unauthorized();
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return Response.json({ error: "JSON fehlt" }, { status: 400 });
  try {
    switch (b.action) {
      case "zahlen":
        return Response.json({ ok: true, ...(await importStats(b.export)) });
      case "import":
        if (!Array.isArray(b.videos)) return Response.json({ error: "videos fehlt" }, { status: 400 });
        return Response.json({ ok: true, ...(await importVault(b.videos)) });
      case "neu": {
        const id = await createVideo(patchFrom(b));
        return Response.json({ ok: true, id, url: `/youtube/${id}` });
      }
      case "setzen": {
        const id = await findVideo(String(b.video ?? ""));
        if (!id) return Response.json({ error: "Video nicht gefunden (Nummer, YouTube-ID oder id:<n>)" }, { status: 404 });
        await updateVideo(id, patchFrom(b));
        return Response.json({ ok: true, id, url: `/youtube/${id}` });
      }
      default:
        return Response.json({ error: "action: zahlen, import, neu oder setzen" }, { status: 400 });
    }
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Fehler" }, { status: 400 });
  }
}
