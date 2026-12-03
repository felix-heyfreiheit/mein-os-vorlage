import "server-only";
import webpush from "web-push";
import { db } from "./db";
import { getSetting, setSetting } from "./settings";

// Web-Push an deine Geräte (Mac und iPhone als installierte App).
// Schlüssel (VAPID) stehen nur in der Server-.env: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.

export type PushPrefs = {
  morningOn: boolean;
  morning: string; // HH:MM
  windowsOn: boolean;
  windows: string[]; // Entscheidungsfenster, HH:MM
  urgent: boolean; // sofort, wenn eine Session blockiert ist
};

export const DEFAULT_PREFS: PushPrefs = { morningOn: true, morning: "07:00", windowsOn: true, windows: ["11:00", "15:00", "18:00"], urgent: false };

export async function pushPrefs(): Promise<PushPrefs> {
  return { ...DEFAULT_PREFS, ...(await getSetting<Partial<PushPrefs>>("push", {})) };
}

export async function savePushPrefs(p: PushPrefs): Promise<void> {
  await setSetting("push", p);
}

export function vapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function configure(): boolean {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.ORIGIN ?? "https://os.example.com", pub, priv);
  return true;
}

export type Subscription = { id: number; label: string; createdAt: string; lastOkAt: string | null };

export async function listSubscriptions(): Promise<Subscription[]> {
  const { rows } = await db().query("SELECT id, label, created_at, last_ok_at FROM push_subscriptions ORDER BY id");
  return rows.map((r) => ({
    id: r.id,
    label: r.label || "Gerät",
    createdAt: (r.created_at as Date).toISOString(),
    lastOkAt: r.last_ok_at ? (r.last_ok_at as Date).toISOString() : null,
  }));
}

export async function saveSubscription(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, label: string): Promise<void> {
  await db().query(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth, label) VALUES ($1, $2, $3, $4)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, label = EXCLUDED.label`,
    [sub.endpoint, sub.keys.p256dh, sub.keys.auth, label.slice(0, 60)],
  );
}

export async function removeSubscription(id: number): Promise<void> {
  await db().query("DELETE FROM push_subscriptions WHERE id = $1", [id]);
}

export type PushMessage = { title: string; body: string; url?: string; tag?: string };

// Für die Mac-App: Mitteilungen seit einer Nummer (die App fragt regelmäßig nach)
export type AppNotification = { id: number; title: string; body: string; url: string; tag: string };

export async function appNotificationsAfter(after: number | null): Promise<{ items: AppNotification[]; last: number }> {
  const max = await db().query("SELECT COALESCE(max(id), 0)::int AS id FROM app_notifications");
  const last: number = max.rows[0].id;
  // Erster Abruf einer frisch installierten App: nur den Stand merken, nichts Altes nachliefern
  if (after === null) return { items: [], last };
  const { rows } = await db().query(
    "SELECT id, title, body, url, tag FROM app_notifications WHERE id > $1 AND created_at > now() - interval '1 day' ORDER BY id LIMIT 20",
    [after],
  );
  return { items: rows, last };
}

async function rememberForApp(msg: PushMessage) {
  try {
    await db().query("INSERT INTO app_notifications (title, body, url, tag) VALUES ($1, $2, $3, $4)", [
      msg.title.slice(0, 200),
      msg.body.slice(0, 1000),
      msg.url ?? "/",
      msg.tag ?? "mein-os",
    ]);
    await db().query("DELETE FROM app_notifications WHERE created_at < now() - interval '7 days'");
  } catch (err) {
    console.error("App-Mitteilung:", (err as Error).message);
  }
}

export async function sendPush(msg: PushMessage): Promise<{ sent: number; failed: number }> {
  await rememberForApp(msg);
  if (!configure()) return { sent: 0, failed: 0 };
  const { rows } = await db().query("SELECT id, endpoint, p256dh, auth FROM push_subscriptions");
  let sent = 0;
  let failed = 0;
  const payload = JSON.stringify({ title: msg.title, body: msg.body, url: msg.url ?? "/", tag: msg.tag ?? "mein-os" });
  for (const r of rows) {
    try {
      await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, payload, { TTL: 3600 });
      await db().query("UPDATE push_subscriptions SET last_ok_at = now() WHERE id = $1", [r.id]);
      sent++;
    } catch (err) {
      failed++;
      const status = (err as { statusCode?: number }).statusCode;
      // Gerät hat die Erlaubnis entzogen oder die App gelöscht
      if (status === 404 || status === 410) await db().query("DELETE FROM push_subscriptions WHERE id = $1", [r.id]);
      else console.error("Push:", status, (err as Error).message);
    }
  }
  return { sent, failed };
}
