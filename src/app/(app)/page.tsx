import type { Metadata } from "next";
import Link from "next/link";
import { PushNudge } from "@/components/PushNudge";
import { ThemeToggle } from "@/components/ThemeToggle";
import { HomeKalender, type KalDay } from "@/components/home/HomeKalender";
import { HomeHabits } from "@/components/home/HomeHabits";
import { ArrowIcon, HomeFocus } from "@/components/home/HomeFocus";
import { Tracker } from "@/components/ziele/ZieleView";
import { listAreas, listProjects } from "@/lib/data";
import { listObjectives } from "@/lib/ziele";
import { goalProgress, objectiveProgress } from "@/lib/ziele-shared";
import { colorKey, colorStyle } from "@/lib/farben";
import { TZ, addDays, formatDue, isOverdue, todayISO } from "@/lib/format";
import { loadKalender } from "@/lib/kalender-data";
import { lastFocusNote } from "@/lib/focus";
import { focusQueue, planWeek } from "@/lib/fokus-plan";
import { listHabits } from "@/lib/habits";
import { HOME_TZ, fromZoned, placeOf, weekStart } from "@/lib/zeit";
import { PROFIL } from "@/profil";

// Startseite als Bento im Stil „Route 1“ (20.11.2026): helle und dunkle Kacheln im Wechsel, Pillen,
// runde Pfeilknöpfe, Farben aus dem OS (Petrol). Oben Kalender mit Zeitleiste, Plan für heute aus dem Fokus, Habits;
// darunter Ziele mit ihren Key Results und Projekte als Fotokacheln. Entscheidungen, Prio, Claude, Energie,
// Pipeline und Postfach sind raus (Entscheidungen zeigt die Zahl in der Seitenleiste).
export const metadata: Metadata = { title: "Home" };
export const dynamic = "force-dynamic";

function greeting(hour: number) {
  if (hour < 11) return "Guten Morgen";
  if (hour < 18) return "Hallo";
  return "Guten Abend";
}

const dayNum = new Intl.DateTimeFormat("de-DE", { day: "numeric", timeZone: "UTC" });
const dayWd = new Intl.DateTimeFormat("de-DE", { weekday: "short", timeZone: "UTC" });
const evDay = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: TZ });

export default async function HomePage() {
  const now = new Date();
  const hour = Number(
    new Intl.DateTimeFormat("de-DE", { hour: "numeric", hourCycle: "h23", timeZone: TZ })
      .formatToParts(now)
      .find((p) => p.type === "hour")?.value ?? 12,
  );
  const date = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: TZ }).format(now);
  const time = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(now);
  const timeHome = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: HOME_TZ }).format(now);
  const today = todayISO(now);
  const tomorrow = addDays(today, 1);

  const [kalender, queue, week, lastNote, habits, objectives, areas, projects] = await Promise.all([
    loadKalender(today, addDays(today, 6), false),
    focusQueue(6).catch(() => []),
    planWeek(weekStart(today)).catch(() => null),
    lastFocusNote().catch(() => null),
    listHabits(today).catch(() => []),
    listObjectives(today).catch(() => []),
    listAreas().catch(() => []),
    listProjects(),
  ]);

  const events = kalender.state === "ok" ? kalender.events.filter((e) => e.response !== "declined") : [];
  const days: KalDay[] = Array.from({ length: 7 }, (_, i) => {
    const iso = addDays(today, i);
    const at = new Date(`${iso}T00:00:00Z`);
    const count = events.filter((e) => (e.allDay ? e.start <= iso && iso < e.end : evDay.format(new Date(e.start)) === iso)).length;
    return { iso, num: dayNum.format(at).replace(".", ""), wd: dayWd.format(at).replace(".", ""), count };
  });

  const doneToday = week ? week.tasks.filter((t) => t.done && t.dueDate === today).length : 0;
  const planned = queue.length + doneToday;
  const [first, ...rest] = queue;
  const sub = (t: (typeof queue)[number]) =>
    [t.projectTitle ?? t.areaName, t.dueDate && isOverdue(t.dueDate, today) ? formatDue(t.dueDate, today) : null].filter(Boolean).join(" · ");

  const goals = objectives.filter((o) => !o.doneAt && !o.archivedAt);
  const active = projects.filter((p) => p.status === "aktiv").slice(0, 8);

  return (
    <>
      <header className="hm-top">
        {PROFIL.foto ? (
          // eslint-disable-next-line @next/next/no-img-element -- kleines lokales Bild
          <img src={PROFIL.foto} alt="" className="hm-top-face" width={52} height={52} />
        ) : (
          <span className="hm-top-face os-avatar" aria-hidden="true">{PROFIL.name.slice(0, 1)}</span>
        )}
        <div className="hm-top-text">
          <h1>{greeting(hour)}, {PROFIL.name}</h1>
          <span>{date}</span>
        </div>
        <span className="hm-pill">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>
          {time}{PROFIL.ort ? ` ${PROFIL.ort}` : ""}
        </span>
        {HOME_TZ !== TZ && <span className="hm-pill is-muted">{timeHome} {placeOf(HOME_TZ, now).land}</span>}
        <ThemeToggle />
      </header>

      <PushNudge />

      <div className="hm-bento">
        <HomeKalender events={events} days={days} now={now.getTime()} end={fromZoned(addDays(tomorrow, 1)).getTime()} state={kalender.state === "ok" ? "ok" : kalender.state === "aus" ? "aus" : "fehler"} />

        <HomeFocus
          task={first ? { id: first.id, title: first.title, sub: sub(first), focusSeconds: first.focusSeconds, focusSince: first.focusSince } : null}
          next={rest.slice(0, 2).map((t) => ({ id: t.id, title: t.title }))}
          done={doneToday}
          planned={planned}
          resume={lastNote && lastNote.note ? { href: lastNote.taskId ? `/fokus?task=${lastNote.taskId}` : "/fokus", title: lastNote.title, note: lastNote.note } : null}
        />

        <HomeHabits habits={habits} today={today} />

        {goals.length === 0 ? (
          <div className="hm-t hm-span-12">
            <span className="hm-meta">Noch keine aktiven Ziele. <Link href="/ziele">Objective anlegen</Link></span>
          </div>
        ) : (
          goals.map((o, i) => {
            const pr = objectiveProgress(o, today);
            const area = areas.find((a) => a.id === o.areaId);
            return (
              <article key={o.id} className={`hm-t hm-goal${i === 0 ? " is-sea" : ""}`} data-color={colorKey(area?.color) ?? "meer"} style={colorStyle(area?.color)}>
                <div className="hm-th">
                  <span className="hm-chip">{area?.name ?? "Ziel"}</span>
                  <span className="hm-grow" />
                  <span className="hm-goal-pct">{o.krs.length ? `${Math.round(pr.pct)} %` : "–"}</span>
                  <Link href={`/ziele/${o.id}`} className="hm-arrow" aria-label={`${o.title} öffnen`}><ArrowIcon /></Link>
                </div>
                <Link href={`/ziele/${o.id}`} className="hm-goal-title">{o.title}</Link>
                {o.krs.length === 0 ? (
                  <span className="hm-meta">Noch keine Key Results</span>
                ) : (
                  <ul className="hm-krs">
                    {o.krs.map((k) => {
                      const p = goalProgress(k, today);
                      const quick = k.source === "manuell" && !k.doneAt && (k.kind === "zaehler" || k.kind === "woche");
                      return (
                        <li key={k.id} className={`hm-kr${p.reached ? " is-reached" : ""}`}>
                          <div className="hm-kr-row">
                            <span>{k.title}</span>
                            <b>{p.head}</b>
                          </div>
                          <span className="hm-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.pct)} aria-label={k.title}>
                            <span style={{ width: `${p.pct}%` }} />
                            {p.expected !== null && <i style={{ left: `${p.expected}%` }} title="Stand laut Zeitplan" />}
                          </span>
                          {quick && <Tracker goal={k} compact mini />}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </article>
            );
          })
        )}

        {active.map((p) => {
          const v = p.total ? p.done / p.total : 0;
          const area = areas.find((a) => a.id === p.areaId);
          return (
            <Link
              key={p.id}
              href={`/projekte/${p.id}`}
              className={`hm-t hm-shot${p.cover ? " has-image" : ""}`}
              data-color={colorKey(p.color) ?? "meer"}
              style={{ ...colorStyle(p.color), ...(p.cover ? { backgroundImage: `url(${p.cover})` } : {}) }}
            >
              {!p.cover && <span className="hm-shot-letter" aria-hidden="true">{p.title.slice(0, 1)}</span>}
              {area && <span className="hm-chip is-glass">{area.name}</span>}
              <span className="hm-shot-foot">
                <strong>{p.title}</strong>
                <span className="hm-pill is-white">{p.total ? `${Math.round(v * 100)} %` : "neu"}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </>
  );
}
