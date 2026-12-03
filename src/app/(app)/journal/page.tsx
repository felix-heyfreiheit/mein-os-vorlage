import type { Metadata } from "next";
import { JournalApp, type JournalTab } from "@/components/journal/JournalApp";
import { todayISO } from "@/lib/format";
import { journalPrefs, listJournalAreas, readVault } from "@/lib/journal";
import { isDay } from "@/lib/journal-shared";
import { LOCK_SETTING, type LockConfig } from "@/lib/notiz-schloss-shared";
import { currentWeek, reviewHints } from "@/lib/rueckblick";
import { getSetting } from "@/lib/settings";
import { weekStart } from "@/lib/zeit";

export const metadata: Metadata = { title: "Journal" };
export const dynamic = "force-dynamic";

const TABS: JournalTab[] = ["heute", "eintraege", "woche", "verlauf"];

// Journal im Tresor (29.11.2026). Die Seite trägt nur Geheimtexte, der Browser öffnet sie nach Touch ID oder Passwort.
export default async function JournalPage({ searchParams }: PageProps<"/journal">) {
  const sp = await searchParams;
  const tab = TABS.includes(sp.tab as JournalTab) ? (sp.tab as JournalTab) : "heute";
  const thisWeek = currentWeek();
  const week = isDay(sp.woche) && weekStart(sp.woche) <= thisWeek ? weekStart(sp.woche) : null;
  const [vault, areas, prefs, lockConfig, hints] = await Promise.all([
    readVault(),
    listJournalAreas(true),
    journalPrefs(),
    getSetting<LockConfig | null>(LOCK_SETTING, null),
    reviewHints().catch(() => []),
  ]);
  return (
    <JournalApp
      tab={tab}
      week={week}
      thisWeek={thisWeek}
      today={todayISO()}
      vault={vault}
      areas={areas}
      prefs={prefs}
      lockConfig={lockConfig}
      hints={hints}
    />
  );
}
