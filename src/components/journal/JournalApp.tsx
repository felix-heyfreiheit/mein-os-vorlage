"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Empty, PageHeader } from "@/components/PageHeader";
import { WeekReflection, type ReflectionMemory } from "@/components/Reflexion";
import { lockAll } from "@/lib/notiz-schloss";
import { addDays, TZ } from "@/lib/format";
import {
  AAD_THOUGHT,
  aadEntry,
  aadReflection,
  cleanEntry,
  cleanReflection,
  cleanThought,
  type EntryContent,
  type JournalArea,
  type ReflectionContent,
  type ReviewHint,
  type VaultEntry,
  type VaultReflection,
  type VaultThought,
} from "@/lib/journal-shared";
import type { LockConfig } from "@/lib/notiz-schloss-shared";
import { pendingThoughts, usePendingKey } from "@/lib/offline/overlays";
import { pendingCheckins, pendingReflection } from "@/lib/offline/queue";
import { EMPTY_ANSWERS } from "@/lib/reflexion-shared";
import { dayParts, isoWeek } from "@/lib/zeit";
import { LockIcon, useUnlocked } from "@/components/notizen/Lock";
import { AreaIcon } from "./icons";
import { AreaSettings, CopyButton, DeleteButton, JournalSettings, ThoughtForm } from "./JournalBits";
import { JournalCharts } from "./JournalCharts";
import { JournalGate } from "./Tresor";
import { useOpened } from "./useOpened";

// Journal im Tresor: Reiter Heute, Einträge, Wochenreview, Verlauf. Alles wird erst hier im Browser entschlüsselt.

export type JournalTab = "heute" | "eintraege" | "woche" | "verlauf";
const TAB_LABEL: Record<JournalTab, string> = { heute: "Heute", eintraege: "Einträge", woche: "Wochenreview", verlauf: "Verlauf" };

export type OpenEntry = { day: string; doneAt: string | null; c: EntryContent; waiting: boolean };
export type OpenReflection = { weekStart: string; doneAt: string | null; c: ReflectionContent };

type Props = {
  tab: JournalTab;
  week: string | null;
  thisWeek: string;
  today: string;
  vault: { entries: VaultEntry[]; thoughts: VaultThought[]; reflections: VaultReflection[]; legacy: number };
  areas: JournalArea[];
  prefs: { pushCheckin: boolean };
  lockConfig: LockConfig | null;
  hints: ReviewHint[];
};

const QUESTIONS: { key: "gedanken" | "dankbar" | "freude" | "verantwortung"; label: string }[] = [
  { key: "gedanken", label: "Gedanken" },
  { key: "dankbar", label: "Dankbar für" },
  { key: "freude", label: "Freue mich auf" },
  { key: "verantwortung", label: "Verantwortung für" },
];

const when = (iso: string) =>
  new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(iso));

export function JournalApp(props: Props) {
  const unlocked = useUnlocked();
  return (
    <>
      <PageHeader
        kicker="Nur für dich, Claude liest nicht mit"
        title="Journal"
        tools={
          unlocked ? (
            <button type="button" className="os-next-btn is-md" onClick={lockAll} title="Journal wieder sperren">
              <LockIcon size={16} /> Sperren
            </button>
          ) : undefined
        }
      />
      <JournalGate config={props.lockConfig} legacy={props.vault.legacy}>
        <JournalOpen {...props} />
      </JournalGate>
    </>
  );
}

function JournalOpen({ tab, week, thisWeek, today, vault, areas, prefs, hints }: Props) {
  // Offline Gespeichertes, bis es abgeglichen ist
  const queueKey = usePendingKey();
  const local = useMemo(
    () => (typeof window === "undefined" || queueKey === undefined ? { checkins: [], thoughts: [] } : { checkins: pendingCheckins(), thoughts: pendingThoughts() }),
    [queueKey],
  );

  const sealedEntries = useMemo(() => {
    const byDay = new Map<string, string>();
    for (const e of vault.entries) if (e.cipher) byDay.set(e.day, e.cipher);
    for (const p of local.checkins) byDay.set(p.day, p.cipher);
    return [...byDay].map(([day, cipher]) => ({ id: day, aad: aadEntry(day), cipher }));
  }, [vault.entries, local.checkins]);
  const sealedThoughts = useMemo(
    () => [
      ...vault.thoughts.map((t) => ({ id: String(t.id), aad: AAD_THOUGHT, cipher: t.cipher })),
      ...local.thoughts.map((t) => ({ id: `w:${t.key}`, aad: AAD_THOUGHT, cipher: t.cipher })),
    ],
    [vault.thoughts, local.thoughts],
  );
  const sealedRefl = useMemo(
    () =>
      vault.reflections.flatMap((r) => {
        const cipher = (typeof window !== "undefined" ? pendingReflection(r.weekStart).cipher : null) ?? r.cipher;
        return cipher ? [{ id: r.weekStart, aad: aadReflection(r.weekStart), cipher }] : [];
      }),
    // queueKey: nach dem Abgleich neu lesen
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vault.reflections, queueKey],
  );

  const entriesMap = useOpened(sealedEntries, cleanEntry);
  const thoughtsMap = useOpened(sealedThoughts, cleanThought);
  const reflMap = useOpened(sealedRefl, cleanReflection);

  const entries: OpenEntry[] = useMemo(() => {
    if (!entriesMap) return [];
    const done = new Map(vault.entries.map((e) => [e.day, e.doneAt]));
    const waiting = new Set(local.checkins.map((c) => c.day));
    const finished = new Set(local.checkins.filter((c) => c.finished).map((c) => c.day));
    return [...entriesMap]
      .map(([day, c]) => ({ day, c, doneAt: done.get(day) ?? (finished.has(day) ? new Date().toISOString() : null), waiting: waiting.has(day) }))
      .sort((a, b) => b.day.localeCompare(a.day));
  }, [entriesMap, vault.entries, local.checkins]);

  const reflections: OpenReflection[] = useMemo(() => {
    if (!reflMap) return [];
    return vault.reflections.map((r) => ({
      weekStart: r.weekStart,
      doneAt: r.doneAt,
      c: reflMap.get(r.weekStart) ?? { rating: null, answers: { ...EMPTY_ANSWERS, prioritaeten: ["", "", ""] } },
    }));
  }, [reflMap, vault.reflections]);

  // Wie oft jeder Bereich in den letzten 90 Tagen gewählt wurde
  const areasWithUses = useMemo(() => {
    const from = addDays(today, -89);
    const uses = new Map<number, number>();
    for (const e of entries) if (e.day >= from) for (const id of e.c.fokus) uses.set(id, (uses.get(id) ?? 0) + 1);
    return areas.map((a) => ({ ...a, uses: uses.get(a.id) ?? 0 }));
  }, [entries, areas, today]);

  const ready = entriesMap && thoughtsMap && reflMap;

  return (
    <>
      <nav className="os-seg jr-tabs" aria-label="Journal">
        {(Object.keys(TAB_LABEL) as JournalTab[]).map((t) => (
          <Link key={t} href={t === "heute" ? "/journal" : `/journal?tab=${t}`} aria-current={tab === t ? "page" : undefined}>
            {TAB_LABEL[t]}
          </Link>
        ))}
      </nav>
      {!ready ? (
        <section className="os-card" aria-busy="true">
          <p className="os-card-meta" style={{ margin: 0 }}>Öffnet …</p>
        </section>
      ) : tab === "heute" ? (
        <TabHeute
          today={today}
          entries={entries}
          thoughts={[
            ...local.thoughts.map((t) => ({ id: `w:${t.key}`, at: new Date(t.at).toISOString(), body: thoughtsMap.get(`w:${t.key}`)?.body ?? "", waiting: true })),
            ...vault.thoughts.map((t) => ({ id: String(t.id), at: t.createdAt, body: thoughtsMap.get(String(t.id))?.body ?? "(nicht lesbar)", waiting: false })),
          ]}
          areas={areasWithUses}
          prefs={prefs}
        />
      ) : tab === "eintraege" ? (
        <TabEintraege entries={entries} areas={areasWithUses} today={today} />
      ) : tab === "woche" ? (
        <TabWoche week={week} thisWeek={thisWeek} today={today} entries={entries} reflections={reflections} hints={hints} areas={areasWithUses} />
      ) : (
        <JournalCharts entries={entries} reflections={reflections} areas={areasWithUses} today={today} thisWeek={thisWeek} />
      )}
    </>
  );
}

// ---------- Heute ----------

function TabHeute({
  today,
  entries,
  thoughts,
  areas,
  prefs,
}: {
  today: string;
  entries: OpenEntry[];
  thoughts: { id: string; at: string; body: string; waiting: boolean }[];
  areas: JournalArea[];
  prefs: { pushCheckin: boolean };
}) {
  const todayEntry = entries.find((e) => e.day === today) ?? null;
  const last7 = entries.filter((e) => e.day > addDays(today, -7) && e.c.energy !== null);
  const avg = last7.length ? last7.reduce((a, e) => a + (e.c.energy ?? 0), 0) / last7.length : null;
  return (
    <>
      <section className="os-card jr-today" aria-labelledby="jr-heute">
        <div className="os-card-head">
          <h2 id="jr-heute" className="os-card-title">Check-in {dayParts(today).long}</h2>
          {todayEntry?.c.energy && <span className="jr-energy-badge" data-level={todayEntry.c.energy}>Energie {todayEntry.c.energy}</span>}
        </div>
        <p className="os-card-meta" style={{ margin: 0 }}>
          {todayEntry?.doneAt
            ? "Erledigt. Du kannst ihn jederzeit ansehen oder ergänzen."
            : todayEntry
              ? "Angefangen. Mach weiter, wo du aufgehört hast."
              : "Sechs kurze Fragen, eine pro Bildschirm."}
          {avg !== null && ` Energie der letzten 7 Tage im Schnitt ${avg.toLocaleString("de-DE", { maximumFractionDigits: 1 })}.`}
        </p>
        <div>
          <Link href="/journal/checkin" className="os-btn">
            {todayEntry?.doneAt ? "Heutigen Check-in ansehen" : todayEntry ? "Check-in fortsetzen" : "Check-in starten"}
          </Link>
        </div>
      </section>

      <section className="os-card" aria-labelledby="jr-gedanke">
        <h2 id="jr-gedanke" className="os-card-title">Gedanke notieren</h2>
        <ThoughtForm />
        {thoughts.length > 0 && (
          <ul className="jr-entries">
            {thoughts.map((t) => (
              <li key={t.id} className="jr-entry">
                <div className="jr-entry-head">
                  <span className="os-card-meta">
                    {when(t.at)}
                    {t.waiting ? " · wartet auf Abgleich" : ""}
                  </span>
                  <span className="jr-nav-right">
                    <CopyButton text={t.body} title="Gedanken kopieren" />
                    {!t.waiting && <DeleteButton what="Diesen Gedanken" thought={Number(t.id)} />}
                  </span>
                </div>
                <p className="jr-text os-selectable" style={{ margin: 0 }}>{t.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="os-card" aria-labelledby="jr-einst">
        <h2 id="jr-einst" className="os-card-title">Einstellungen</h2>
        <JournalSettings prefs={prefs} />
        <details className="jr-details">
          <summary>Bereiche verwalten</summary>
          <p className="os-card-meta" style={{ margin: "4px 0 12px" }}>Ausgeblendete Bereiche bleiben in alten Einträgen stehen.</p>
          <AreaSettings areas={areas} />
        </details>
        <p className="os-card-meta" style={{ margin: 0 }}>
          Check-ins, Gedanken und Wochenreviews werden auf deinem Gerät verschlüsselt, mit demselben Schlüssel wie gesperrte Notizen. Der Server, die
          Backups und Claude sehen nur Zeichensalat, nicht einmal deine Energie. Passwort ändern und Touch ID hinzufügen geht bei den Notizen.
        </p>
      </section>
    </>
  );
}

// ---------- Einträge ----------

function TabEintraege({ entries, areas, today }: { entries: OpenEntry[]; areas: JournalArea[]; today: string }) {
  const byId = new Map(areas.map((a) => [a.id, a]));
  return (
    <section className="os-card" aria-labelledby="jr-eintraege">
      <div className="os-card-head">
        <h2 id="jr-eintraege" className="os-card-title">Check-ins</h2>
        <span className="os-tile-count">{entries.length}</span>
      </div>
      {entries.length === 0 ? (
        <Empty title="Noch kein Check-in">Sechs kurze Fragen, eine pro Bildschirm, in ein bis zwei Minuten. Der Morgen-Push bringt dich direkt hin.</Empty>
      ) : (
        <ul className="jr-entries">
          {entries.map((e) => (
            <EntryItem key={e.day} e={e} areas={byId} today={today} />
          ))}
        </ul>
      )}
    </section>
  );
}

function EntryItem({ e, areas, today }: { e: OpenEntry; areas: Map<number, JournalArea>; today: string }) {
  const p = dayParts(e.day);
  const c = e.c;
  const chosen = c.fokus.map((id) => areas.get(id)).filter((a): a is JournalArea => !!a);
  const hasText = QUESTIONS.some((q) => c[q.key].trim());
  return (
    <li className="jr-entry">
      <div className="jr-entry-head">
        <span className="jr-entry-day">
          {e.day === today ? "Heute" : `${p.weekday} ${p.day}.${e.day.slice(5, 7)}.`}
          {c.energy && <span className="jr-energy-badge" data-level={c.energy}>{c.energy}</span>}
          {!e.doneAt && <span className="os-card-meta">angefangen</span>}
          {e.waiting && <span className="os-card-meta">wartet auf Abgleich</span>}
        </span>
        <span className="jr-nav-right">
          {hasText && (
            <CopyButton
              text={[
                `${p.weekday} ${p.day}.${e.day.slice(5, 7)}.${c.energy ? `\nEnergie ${c.energy}/10` : ""}${chosen.length ? `\nFokus: ${chosen.map((a) => a.name).join(", ")}` : ""}`,
                ...QUESTIONS.filter((q) => c[q.key].trim()).map((q) => `${q.label}\n${c[q.key].trim()}`),
              ].join("\n\n")}
              label="Alles kopieren"
              title="Ganzen Check-in kopieren"
            />
          )}
          <Link href={`/journal/checkin?tag=${e.day}`} className="jr-mini">Bearbeiten</Link>
          <DeleteButton what="Diesen Check-in" day={e.day} />
        </span>
      </div>
      {chosen.length > 0 && (
        <span className="jr-tags">
          {chosen.map((a) => (
            <span key={a.id} className="jr-tag" data-color={a.color ?? "grau"}>
              <AreaIcon name={a.icon} size={14} />
              {a.name}
            </span>
          ))}
        </span>
      )}
      {hasText && (
        <dl className="jr-summary is-compact">
          {QUESTIONS.map((q) =>
            c[q.key] ? (
              <div key={q.key}>
                <dt className="jr-dt">
                  <span>{q.label}</span>
                  <CopyButton text={c[q.key]} title={`${q.label} kopieren`} />
                </dt>
                <dd className="jr-text os-selectable">{c[q.key]}</dd>
              </div>
            ) : null,
          )}
        </dl>
      )}
    </li>
  );
}

// ---------- Wochenreview ----------

function TabWoche({
  week,
  thisWeek,
  today,
  entries,
  reflections,
  hints,
  areas,
}: {
  week: string | null;
  thisWeek: string;
  today: string;
  entries: OpenEntry[];
  reflections: OpenReflection[];
  hints: ReviewHint[];
  areas: JournalArea[];
}) {
  const weeks = [...new Set([thisWeek, ...reflections.map((r) => r.weekStart), ...hints.map((h) => h.weekStart)])]
    .filter((w) => w <= thisWeek)
    .sort()
    .reverse()
    .slice(0, 30);
  const wanted = week ?? thisWeek;
  const refl = reflections.find((r) => r.weekStart === wanted) ?? null;
  const prev = reflections.find((r) => r.weekStart === addDays(wanted, -7)) ?? null;
  const hint = hints.find((h) => h.weekStart === wanted) ?? null;
  const days = entries.filter((e) => e.day >= wanted && e.day < addDays(wanted, 7));
  const memories: ReflectionMemory[] = days
    .filter((d) => d.c.dankbar || d.c.freude)
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((d) => ({ day: d.day, label: `${dayParts(d.day).weekday} ${dayParts(d.day).day}.`, dankbar: d.c.dankbar, freude: d.c.freude }));
  const done = new Set(reflections.filter((r) => r.doneAt).map((r) => r.weekStart));

  return (
    <>
      <div className="jr-week-head">
        <span className="os-card-meta">KW {isoWeek(wanted)} · {dayParts(wanted).day}.{wanted.slice(5, 7)}. bis {dayParts(addDays(wanted, 6)).long}</span>
        {weeks.length > 1 && (
          <nav className="os-chips" aria-label="Wochen">
            {weeks.map((w) => (
              <Link key={w} className="os-chip" href={`/journal?tab=woche&woche=${w}`} aria-current={w === wanted ? "page" : undefined}>
                {w === thisWeek ? "Diese Woche" : `KW ${isoWeek(w)}`}
                {done.has(w) ? " ✓" : ""}
              </Link>
            ))}
          </nav>
        )}
      </div>
      <EnergyWeek start={wanted} days={days} areas={areas} today={today} />
      <WeekReflection
        key={wanted}
        week={wanted}
        content={refl?.c ?? { rating: null, answers: { ...EMPTY_ANSWERS, prioritaeten: ["", "", ""] } }}
        doneAt={refl?.doneAt ?? null}
        claudeQuestion={hint?.frage ?? null}
        draft={hint?.draft ?? null}
        memories={memories}
        previous={prev ? { anders: prev.c.answers.anders, prioritaeten: prev.c.answers.prioritaeten } : null}
      />
    </>
  );
}

// Energie pro Tag aus den Morgen-Check-ins und die Bereiche, auf die du dich konzentriert hast
function EnergyWeek({ start, days, areas, today }: { start: string; days: OpenEntry[]; areas: JournalArea[]; today: string }) {
  const byDay = new Map(days.map((d) => [d.day, d]));
  const byId = new Map(areas.map((a) => [a.id, a]));
  const week = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const energies = days.map((d) => d.c.energy).filter((v): v is number => v !== null);
  const avg = energies.length ? energies.reduce((a, b) => a + b, 0) / energies.length : null;
  const counts = new Map<number, number>();
  for (const d of days) for (const id of d.c.fokus) counts.set(id, (counts.get(id) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6);

  return (
    <section className="os-card" aria-labelledby="rb-energie">
      <div className="os-card-head">
        <h2 id="rb-energie" className="os-card-title">Energie und Fokus</h2>
        <span className="os-card-meta">
          {avg !== null ? `Ø ${avg.toLocaleString("de-DE", { maximumFractionDigits: 1 })} an ${energies.length} ${energies.length === 1 ? "Tag" : "Tagen"}` : "keine Check-ins"}
        </span>
      </div>
      {days.length === 0 ? (
        <p className="os-card-meta" style={{ margin: 0 }}>
          In dieser Woche gibt es keinen Morgen-Check-in. {addDays(start, 7) > today && <Link href="/journal/checkin" className="jr-mini">Check-in starten</Link>}
        </p>
      ) : (
        <>
          <div className="rf-week" role="img" aria-label={`Energie pro Tag: ${week.map((d) => `${dayParts(d).weekday} ${byDay.get(d)?.c.energy ?? "keine Angabe"}`).join(", ")}`}>
            {week.map((d) => {
              const e = byDay.get(d)?.c.energy ?? null;
              return (
                <span key={d} className={`rf-day${d > today ? " is-future" : ""}`}>
                  <span className="rf-day-val">{e ?? ""}</span>
                  <span className="rf-day-bar">
                    <span className="jr-bar-fill" data-level={e ?? undefined} style={{ height: e ? `${e * 10}%` : undefined }} />
                  </span>
                  <span className="rf-day-name">{dayParts(d).weekday}</span>
                </span>
              );
            })}
          </div>
          {top.length > 0 && (
            <div className="jr-tags">
              {top.map(([id, n]) => {
                const a = byId.get(id);
                if (!a) return null;
                return (
                  <span key={id} className="jr-tag" data-color={a.color ?? "grau"}>
                    <AreaIcon name={a.icon} size={14} />
                    {a.name}
                    <span className="os-card-meta">{n}×</span>
                  </span>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}

