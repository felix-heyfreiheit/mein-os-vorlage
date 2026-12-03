import { hasSession } from "@/lib/auth";
import { subscribeLive } from "@/lib/live";

// Echtzeit-Sync (Karte 99): Server-Sent Events. Meldet, welche Tabelle sich geändert hat (tasks, board_columns, projects, areas),
// die Geräte holen sich den neuen Stand dann selbst. Herzschlag alle 20 s, damit nginx und iOS die Verbindung offen halten.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  if (!(await hasSession())) return new Response("Nicht angemeldet", { status: 401 });
  const enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (s: string) => {
        try {
          controller.enqueue(enc.encode(s));
        } catch {
          stop();
        }
      };
      // Änderungen kurz bündeln: eine Aktion schreibt oft mehrere Tabellen
      let pending = new Set<string>();
      let timer: ReturnType<typeof setTimeout> | null = null;
      const unsubscribe = subscribeLive((table) => {
        pending.add(table);
        timer ??= setTimeout(() => {
          send(`event: change\ndata: ${[...pending].join(",")}\n\n`);
          pending = new Set();
          timer = null;
        }, 150);
      });
      const beat = setInterval(() => send(": ping\n\n"), 20_000);
      stop = () => {
        unsubscribe();
        clearInterval(beat);
        if (timer) clearTimeout(timer);
        try {
          controller.close();
        } catch {}
      };
      req.signal.addEventListener("abort", stop);
      send("retry: 3000\n: verbunden\n\n");
    },
    cancel() {
      stop();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "Content-Encoding": "none",
    },
  });
}
