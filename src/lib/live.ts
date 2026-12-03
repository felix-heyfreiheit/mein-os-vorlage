import { Client } from "pg";

// Echtzeit-Sync (Karte 99): eine einzige LISTEN-Verbindung pro Prozess, die Meldungen der Datenbank (Trigger os_notify_change)
// an alle offenen /api/live-Verbindungen verteilt. Fällt die Verbindung weg, baut sie sich nach 3 s neu auf.
type Listener = (table: string) => void;
const g = globalThis as unknown as { meinOsLive?: { listeners: Set<Listener>; client: Client | null; connecting: boolean } };

function hub() {
  if (!g.meinOsLive) g.meinOsLive = { listeners: new Set(), client: null, connecting: false };
  return g.meinOsLive;
}

async function connect() {
  const h = hub();
  if (h.client || h.connecting || !process.env.DATABASE_URL) return;
  h.connecting = true;
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  const retry = () => {
    if (h.client === client) h.client = null;
    client.end().catch(() => {});
    if (h.listeners.size) setTimeout(() => void connect(), 3000);
  };
  client.on("notification", (msg) => {
    for (const l of h.listeners) l(msg.payload ?? "");
  });
  client.on("error", retry);
  client.on("end", retry);
  try {
    await client.connect();
    await client.query("LISTEN os_change");
    h.client = client;
  } catch {
    retry();
  } finally {
    h.connecting = false;
  }
}

export function subscribeLive(listener: Listener): () => void {
  const h = hub();
  h.listeners.add(listener);
  void connect();
  return () => {
    h.listeners.delete(listener);
  };
}
