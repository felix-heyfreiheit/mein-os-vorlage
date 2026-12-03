import { hookTokenValid } from "@/lib/claude-sessions";
import { cleanPostfach, mailAbgleich, mailAufgabe, mailErledigt, mailStand, mailTag, savePostfach } from "@/lib/mail";

// Mail-Abgleich für die geplante Aufgabe postfach-morgen (über `mein-os mail …`, gleicher Token wie die Hooks).
// GET  ?tag=YYYY-MM-DD  → Zusammenfassung für die Daily Note, sonst der Stand (offene Mail-Aufgaben)
// POST { aktion: "abgleich" | "erledigt" | "aufgabe" | "postfach", … }. Das OS archiviert nie etwas.

const nope = () => Response.json({ error: "Nicht erlaubt" }, { status: 401 });

export async function GET(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return nope();
  const tag = new URL(request.url).searchParams.get("tag");
  if (tag) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tag)) return Response.json({ error: "Datum ungültig" }, { status: 400 });
    return Response.json(await mailTag(tag));
  }
  return Response.json(await mailStand());
}

export async function POST(request: Request) {
  if (!hookTokenValid(request.headers.get("authorization"))) return nope();
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return Response.json({ error: "Kein JSON" }, { status: 400 });
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  switch (b.aktion) {
    case "abgleich": {
      // Leere Liste nur mit ausdrücklichem leer: true, damit ein gescheiterter Abruf nicht alles abhakt
      const posteingang = list(b.posteingang);
      if (!posteingang.length && b.leer !== true) return Response.json({ error: "Posteingang-Liste fehlt" }, { status: 400 });
      return Response.json(await mailAbgleich(posteingang));
    }
    case "aufgabe": {
      const r = await mailAufgabe({
        thread: String(b.thread ?? ""),
        titel: String(b.titel ?? ""),
        notiz: typeof b.notiz === "string" ? b.notiz : undefined,
        faellig: typeof b.faellig === "string" ? b.faellig : null,
        prio: Number(b.prio) || 0,
        link: typeof b.link === "string" ? b.link : undefined,
        absender: typeof b.absender === "string" ? b.absender : undefined,
        bereich: typeof b.bereich === "string" ? b.bereich : undefined,
        update: typeof b.update === "string" ? b.update : undefined,
        letzte: typeof b.letzte === "string" ? b.letzte : undefined,
      });
      return Response.json(r, { status: r.ok ? 200 : 400 });
    }
    case "erledigt":
      return Response.json(await mailErledigt(list(b.threads)));
    case "postfach":
      await savePostfach(cleanPostfach(b));
      return Response.json({ ok: true });
    default:
      return Response.json({ error: "Unbekannte Aktion" }, { status: 400 });
  }
}
