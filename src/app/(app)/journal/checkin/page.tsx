import type { Metadata } from "next";
import { CheckIn } from "@/components/journal/CheckIn";
import { todayISO } from "@/lib/format";
import { getVaultEntry, legacyCount, listJournalAreas, recentEntries } from "@/lib/journal";
import { isDay } from "@/lib/journal-shared";
import { LOCK_SETTING, type LockConfig } from "@/lib/notiz-schloss-shared";
import { getSetting } from "@/lib/settings";
import { dayParts } from "@/lib/zeit";

export const metadata: Metadata = { title: "Check-in" };
export const dynamic = "force-dynamic";

// Morgen-Check-in. ?tag=JJJJ-MM-TT trägt einen früheren Tag nach. Inhalt nur als Geheimtext (Tresor).
export default async function CheckInPage({ searchParams }: PageProps<"/journal/checkin">) {
  const sp = await searchParams;
  const today = todayISO();
  const day = isDay(sp.tag) && sp.tag <= today ? sp.tag : today;
  const [entry, areas, lockConfig, legacy, recent] = await Promise.all([
    getVaultEntry(day),
    listJournalAreas(),
    getSetting<LockConfig | null>(LOCK_SETTING, null),
    legacyCount(),
    recentEntries(90, today),
  ]);
  const isToday = day === today;
  return (
    <CheckIn
      key={day}
      day={day}
      dayLabel={isToday ? "heute" : dayParts(day).long}
      isToday={isToday}
      entry={entry}
      areas={areas}
      lockConfig={lockConfig}
      legacy={legacy}
      recent={recent}
    />
  );
}
