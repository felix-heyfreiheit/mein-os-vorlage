"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { TZ } from "@/lib/format";
import type { CalEvent } from "@/lib/types";
import { ArrowIcon } from "./HomeFocus";

// Kalender-Kachel auf der Startseite (20.11.2026, Stil Route 1): Tages-Pillen für die Woche und darunter
// eine waagrechte Zeitleiste ab jetzt. Sichtbar sind etwa die nächsten fünf Stunden, seitlich scrollt sie bis
// morgen Abend. Der laufende oder nächste Termin ist dunkel hervorgehoben und hebt sich mit Schatten ab.

const HOUR = 3600_000;
const PX = 96; // Pixel pro Stunde: in die Kachel passen gut vier bis fünf Stunden, der Rest scrollt
const LANE = 60; // Höhe einer Spur

const hourFmt = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: TZ });
const dayKey = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: TZ });
const wdFmt = new Intl.DateTimeFormat("de-DE", { weekday: "short", timeZone: TZ });

export type KalDay = { iso: string; num: string; wd: string; count: number };
type Placed = { ev: CalEvent; s: number; e: number; lane: number };

// Spuren: ein Termin kommt in die erste Spur, in der er nichts überdeckt
function place(events: CalEvent[]): { items: Placed[]; lanes: number } {
  const sorted = events
    .map((ev) => ({ ev, s: new Date(ev.start).getTime(), e: new Date(ev.end).getTime() }))
    .sort((a, b) => a.s - b.s || b.e - a.e);
  const ends: number[] = [];
  const items = sorted.map((it) => {
    let lane = ends.findIndex((end) => end <= it.s);
    if (lane === -1) lane = ends.push(0) - 1;
    ends[lane] = it.e;
    return { ...it, lane };
  });
  return { items, lanes: Math.max(1, ends.length) };
}

function until(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return "gleich";
  if (min < 60) return `in ${min} Min.`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `in ${h} Std. ${m} Min.` : `in ${h} Std.`;
}

export function HomeKalender(props: { events: CalEvent[]; days: KalDay[]; now: number; end: number; state: "ok" | "aus" | "fehler" }) {
  const [now, setNow] = useState(props.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const start = Math.floor(props.now / HOUR) * HOUR - HOUR;
  const end = props.end;
  const width = ((end - start) / HOUR) * PX;
  const x = (t: number) => ((t - start) / HOUR) * PX;

  const timed = useMemo(
    () => props.events.filter((e) => !e.allDay && new Date(e.end).getTime() > start && new Date(e.start).getTime() < end),
    [props.events, start, end],
  );
  const { items, lanes } = useMemo(() => place(timed), [timed]);
  const today = dayKey.format(new Date(props.now));
  const allDay = props.events.filter((e) => e.allDay && e.start <= today && today < e.end);

  const current = timed.find((e) => new Date(e.start).getTime() <= now && now < new Date(e.end).getTime());
  const next = [...timed].sort((a, b) => a.start.localeCompare(b.start)).find((e) => new Date(e.start).getTime() > now);
  const lead = current ?? next;

  const hours: number[] = [];
  for (let t = start; t <= end; t += HOUR) hours.push(t);

  // Beim Öffnen so scrollen, dass „jetzt“ links knapp im Bild steht
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = Math.max(0, x(props.now) - 40);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="hm-t hm-cal" aria-labelledby="hm-cal-title">
      <div className="hm-th">
        <h2 id="hm-cal-title" className="hm-chip"><i />Kalender</h2>
        <span className="hm-grow" />
        <Link href="/kalender?v=tag" className="hm-arrow is-dark" aria-label="Kalender öffnen"><ArrowIcon /></Link>
      </div>

      <div className="hm-days">
        {props.days.map((d) => (
          <Link key={d.iso} href={`/kalender?v=tag&d=${d.iso}`} className={`hm-day${d.iso === today ? " is-today" : ""}`} aria-label={`${d.wd} ${d.num}., ${d.count} Termine`}>
            <b>{d.num}</b>
            <span>{d.wd}</span>
            <i aria-hidden="true">{Array.from({ length: Math.min(d.count, 3) }, (_, k) => <em key={k} />)}</i>
          </Link>
        ))}
      </div>

      {props.state !== "ok" ? (
        <p className="hm-meta">{props.state === "aus" ? "Kalender nicht verbunden." : "Kalender gerade nicht lesbar."}</p>
      ) : (
        <>
          <div className="hm-cal-lead">
            {lead ? (
              <>
                <span className="hm-meta">{current ? "Jetzt" : "Als Nächstes"}</span>
                <strong>{current ? lead.title || "Belegt" : `${until(new Date(lead.start).getTime() - now)} · ${lead.busyOnly ? "Belegt" : lead.title || "Ohne Titel"}`}</strong>
              </>
            ) : (
              <>
                <span className="hm-meta">Frei</span>
                <strong>Keine Termine mehr bis morgen Abend</strong>
              </>
            )}
            {allDay.slice(0, 2).map((e) => <span key={e.id} className="hm-chip is-small">{e.title}</span>)}
          </div>

          <div ref={scroller} className="hm-line-scroll">
            <div className="hm-line" style={{ width, height: lanes * LANE + 28 }}>
              {hours.map((t) => {
                const label = hourFmt.format(new Date(t));
                const midnight = label === "00:00";
                return (
                  <div key={t} className={`hm-line-h${midnight ? " is-day" : ""}`} style={{ left: x(t) }}>
                    <span>{midnight ? wdFmt.format(new Date(t)) : label}</span>
                  </div>
                );
              })}
              {items.map((p) => {
                const left = x(Math.max(p.s, start));
                const w = Math.max(28, x(Math.min(p.e, end)) - left - 4);
                const isLead = p.ev === lead;
                const tentative = p.ev.response === "tentative" || p.ev.response === "needsAction";
                return (
                  <a
                    key={`${p.ev.calendarId}-${p.ev.id}`}
                    href={p.ev.htmlLink || "/kalender?v=tag"}
                    target={p.ev.htmlLink ? "_blank" : undefined}
                    rel="noreferrer"
                    title={`${p.ev.title} · ${hourFmt.format(new Date(p.s))} bis ${hourFmt.format(new Date(p.e))}`}
                    className={`hm-ev${isLead ? " is-lead" : ""}${p.e <= now ? " is-past" : ""}${tentative ? " is-open" : ""}`}
                    style={{ left, width: w, top: p.lane * LANE + 4, "--ev": p.ev.color } as React.CSSProperties}
                  >
                    <span className="hm-ev-title">{p.ev.busyOnly ? "Belegt" : p.ev.title || "Ohne Titel"}</span>
                    <span className="hm-ev-time">{hourFmt.format(new Date(p.s))}</span>
                  </a>
                );
              })}
              <div className="hm-line-now" style={{ left: x(now) }} aria-hidden="true" />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
