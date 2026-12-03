import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Empty, PageHeader } from "@/components/PageHeader";
import { CalendarView, type DayHead, type KalView } from "@/components/kalender/CalendarView";
import { TZ, addDays, todayISO } from "@/lib/format";
import { loadKalender } from "@/lib/kalender-data";
import { KAL_VIEW_COOKIE } from "@/lib/nav";
import { layoutDays } from "@/lib/kalender-layout";
import { HOME_TZ, clockIn, dayParts, isoWeek, placeOf, weekStart, zoned } from "@/lib/zeit";

export const metadata: Metadata = { title: "Kalender" };
export const dynamic = "force-dynamic";

const VIEWS: KalView[] = ["tag", "3tage", "woche", "monat", "liste"];

function fmt(iso: string, o: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("de-DE", { ...o, timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
}

// Erster und letzter Tag des Monats von iso
function monthBounds(iso: string): { first: string; last: string } {
  const [y, m] = iso.split("-").map(Number);
  const first = `${y}-${String(m).padStart(2, "0")}-01`;
  const next = new Date(Date.UTC(y, m, 1));
  return { first, last: addDays(next.toISOString().slice(0, 10), -1) };
}

function shiftMonth(iso: string, by: number): string {
  const [y, m] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + by, 1));
  return t.toISOString().slice(0, 10);
}

export default async function KalenderPage({ searchParams }: PageProps<"/kalender">) {
  const sp = await searchParams;
  const now = new Date();
  const today = todayISO(now);
  const d = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : today;
  // Ansicht aus der Adresse, sonst die zuletzt gewählte
  const remembered = (await cookies()).get(KAL_VIEW_COOKIE)?.value as KalView | undefined;
  const view: KalView = VIEWS.includes(sp.v as KalView) ? (sp.v as KalView) : remembered && VIEWS.includes(remembered) ? remembered : "woche";

  // Sichtbare Tage
  let days: string[];
  if (view === "tag") days = [d];
  else if (view === "3tage") days = [d, addDays(d, 1), addDays(d, 2)];
  else if (view === "monat") {
    const { first, last } = monthBounds(d);
    const start = weekStart(first);
    const end = addDays(weekStart(last), 6);
    days = [];
    for (let x = start; x <= end; x = addDays(x, 1)) days.push(x);
  } else days = Array.from({ length: 7 }, (_, i) => addDays(weekStart(d), i));
  const first = days[0];
  const last = days[days.length - 1];

  const href = (v: KalView, date: string) => `/kalender?v=${v}&d=${date}`;
  const step = view === "tag" ? 1 : view === "3tage" ? 3 : 7;
  const nav = {
    prev: view === "monat" ? href(view, shiftMonth(d, -1)) : href(view, addDays(d, -step)),
    next: view === "monat" ? href(view, shiftMonth(d, 1)) : href(view, addDays(d, step)),
    today: href(view, today),
    views: Object.fromEntries(
      VIEWS.map((v) => [v, href(v, v === "tag" || v === "3tage" ? (days.includes(today) ? today : d) : d)]),
    ) as Record<KalView, string>,
  };

  const monthTitle = fmt(view === "monat" ? d : days[Math.floor(days.length / 2)], { month: "long", year: "numeric" });
  // Am Handy oben nur der Monat, das Jahr nur, wenn es nicht das aktuelle ist
  const mid = view === "monat" ? d : days[Math.floor(days.length / 2)];
  const shortTitle = mid.slice(0, 4) === today.slice(0, 4) ? fmt(mid, { month: "long" }) : monthTitle;
  const kicker =
    view === "tag"
      ? `KW ${isoWeek(d)} · ${dayParts(d).long}`
      : view === "monat"
        ? monthTitle
        : `KW ${isoWeek(first)} · ${fmt(first, { day: "numeric", month: "long" })} bis ${fmt(last, { day: "numeric", month: "long" })}`;

  // Kurz für die Leiste am Desktop, damit sie in eine Zeile passt
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  const range =
    view === "tag"
      ? kicker
      : view === "monat"
        ? monthTitle
        : `KW ${isoWeek(first)} · ${sameMonth ? `${Number(first.slice(8, 10))}.` : fmt(first, { day: "numeric", month: "short" })} bis ${fmt(last, { day: "numeric", month: "short" })}`;
  const data = await loadKalender(first, last, true);

  if (data.state !== "ok") {
    return (
      <>
        <PageHeader kicker={kicker} title="Kalender" />
        <section className="os-card">
          {data.state === "aus" ? (
            <Empty title="Google Kalender ist noch nicht verbunden">
              In den <Link href="/einstellungen/kalender">Einstellungen</Link> einmal verbinden. Danach stehen hier deine Termine, du
              kannst neue anlegen und Kalender anderer Personen einblenden.
            </Empty>
          ) : (
            <Empty title="Kalender gerade nicht erreichbar">
              {data.problem} <Link href="/einstellungen/kalender">Zu den Einstellungen</Link>
            </Empty>
          )}
        </section>
      </>
    );
  }

  // In der Liste nur die Woche, im Monat alle Tage des Rasters
  const layout = layoutDays(days, data.events);
  const heads: DayHead[] = days.map((iso) => ({
    iso,
    weekday: dayParts(iso).weekday,
    day: dayParts(iso).day,
    isToday: iso === today,
    otherMonth: view === "monat" && iso.slice(0, 7) !== d.slice(0, 7),
  }));
  const nowZ = zoned(now);

  return (
    <div className="os-kal-page">
      <PageHeader kicker={kicker} title="Kalender" />
      <CalendarView
        view={view}
        title={shortTitle}
        range={range}
        todayNum={dayParts(today).day}
        days={heads}
        cols={layout.cols}
        bars={layout.bars}
        barLanes={layout.barLanes}
        firstMin={layout.firstMin}
        local={placeOf(TZ, now)}
        home={placeOf(HOME_TZ, now)}
        homeClock={Array.from({ length: 24 }, (_, h) => clockIn(HOME_TZ, first, h * 60))}
        now={now.toISOString()}
        nowMin={days.includes(today) ? nowZ.minutes : null}
        calendars={data.calendars}
        nav={nav}
        failed={data.failed}
      />
    </div>
  );
}
