import Link from "next/link";
import { Empty } from "@/components/PageHeader";
import type { CalEvent } from "@/lib/types";
import { eventTimeLabel } from "@/lib/zeit";

// Karte „Tagesplan“ auf Heute: Termine des Tages, laufender und nächster Termin markiert.
export function DayPlan({ events, now, problem }: { events: CalEvent[] | null; now: string; problem?: string }) {
  if (problem) {
    return (
      <Empty title="Kalender gerade nicht erreichbar">
        {problem} <Link href="/einstellungen/kalender">Zu den Einstellungen</Link>
      </Empty>
    );
  }
  if (!events) {
    return (
      <Empty title="Google Kalender noch nicht verbunden">
        In den <Link href="/einstellungen/kalender">Einstellungen</Link> einmal verbinden, dann stehen hier deine Termine.
      </Empty>
    );
  }
  // Abgesagte Termine gehören nicht in den Tagesplan
  events = events.filter((e) => e.response !== "declined");
  if (events.length === 0) {
    return <Empty title="Heute keine Termine">Freier Tag im Kalender. Zeit für die Prio-Liste.</Empty>;
  }

  const t = new Date(now).getTime();
  const nextId = events.find((e) => !e.allDay && new Date(e.start).getTime() > t)?.id;
  return (
    <ul className="os-list">
      {events.map((ev) => {
        const s = new Date(ev.start).getTime();
        const e = new Date(ev.end).getTime();
        const running = !ev.allDay && s <= t && t < e;
        const past = !ev.allDay && e <= t;
        const joinable = ev.meetLink && !ev.allDay && s - 10 * 60_000 <= t && t < e;
        return (
          <li key={`${ev.calendarId}-${ev.id}`} className={`os-plan-item${past ? " is-past" : ""}`}>
            <span className="os-agenda-time">{eventTimeLabel(ev).split(",")[0]}</span>
            <span className="os-dot-c" style={{ "--c": ev.color } as React.CSSProperties} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="os-agenda-title">{ev.title}</span>
              {!ev.calendarName.startsWith("Mein") && <span className="os-card-meta"> · {ev.calendarName}</span>}
            </span>
            {running && <span className="os-pill">Jetzt</span>}
            {ev.id === nextId && !running && <span className="os-pill">Als Nächstes</span>}
            {joinable && (
              <a className="os-next-btn" href={ev.meetLink} target="_blank" rel="noreferrer">Beitreten</a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
