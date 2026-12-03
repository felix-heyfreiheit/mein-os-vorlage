import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { InboxView } from "@/components/InboxView";
import { listDecisions } from "@/lib/inbox";
import { pushPrefs } from "@/lib/push";
import { nextWindow } from "@/lib/scheduler";

export const metadata: Metadata = { title: "Entscheidungen" };
export const dynamic = "force-dynamic";

export default async function InboxPage() {
  const [all, next, prefs] = await Promise.all([listDecisions(true), nextWindow(), pushPrefs()]);
  const now = new Date();
  const items = all.filter((d) => !d.snoozedUntil || new Date(d.snoozedUntil) <= now);
  const snoozed = all.filter((d) => d.snoozedUntil && new Date(d.snoozedUntil) > now);
  const blocked = items.filter((d) => d.blocked).length;
  const decide = items.filter((d) => d.needsYou).length;
  const look = items.length - decide;
  const kicker = [
    decide === 0 ? "nichts zu entscheiden" : decide === 1 ? "1 Entscheidung" : `${decide} Entscheidungen`,
    blocked ? `${blocked} blockiert` : "",
    look ? `${look} fertig zum Ansehen` : "",
    prefs.windowsOn && next ? `nächstes Fenster ${next.label}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <PageHeader kicker={kicker} title="Entscheidungen" />
      <InboxView items={items} snoozed={snoozed} nextLabel={next?.label ?? null} now={now.toISOString()} />
      <p className="os-card-meta" style={{ margin: "0 8px" }}>
        Fenster und Benachrichtigungen stellst du in den <Link href="/einstellungen/benachrichtigungen">Einstellungen</Link> ein.
      </p>
    </>
  );
}
