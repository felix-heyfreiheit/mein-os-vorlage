"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { moveCalendarEvent, setCalendarShown, setOverlay } from "@/app/(app)/kalender-actions";
import { CAL_OFFLINE, isOnline } from "@/lib/offline/net";
import { addDays } from "@/lib/format";
import type { Bar, DayCol } from "@/lib/kalender-layout";
import { KAL_VIEW_COOKIE } from "@/lib/nav";
import type { CalEvent, CalendarInfo } from "@/lib/types";
import { eventTimeLabel, fromZoned, hhmm } from "@/lib/zeit";
import { EventDialog } from "./EventDialog";
import { NewEventDialog, type NewEventDraft } from "./NewEventDialog";
import { evKey, useCalDrag, type MoveChange } from "./useCalDrag";

export type KalView = "tag" | "3tage" | "woche" | "monat" | "liste";
export type DayHead = { iso: string; weekday: string; day: string; isToday: boolean; otherMonth?: boolean };
export type Place = { flag: string; land: string; offset: string };

type Props = {
  view: KalView;
  title: string; // „November 2026“
  range: string; // „KW 46 · 9. November bis 15. November“, am Desktop in der Leiste statt großem Seitenkopf
  todayNum: string;
  days: DayHead[];
  cols: DayCol[];
  bars: Bar[];
  barLanes: number;
  firstMin: number;
  now: string; // Zeitpunkt beim Laden (ISO)
  nowMin: number | null; // Minuten seit Mitternacht, wenn heute sichtbar ist
  calendars: CalendarInfo[];
  nav: { prev: string; next: string; today: string; views: Record<KalView, string> };
  failed: string[];
  local: Place; // Standort (Termine stehen in dieser Zeit)
  home: Place; // Deutschland als zweite Zeitzone
  homeClock: string[]; // Uhrzeit in Deutschland zu jeder vollen Stunde am Standort
};

const VIEW_LABEL: Record<KalView, string> = { tag: "Tag", "3tage": "3 Tage", woche: "Woche", monat: "Monat", liste: "Liste" };
const VIEW_ORDER: KalView[] = ["tag", "3tage", "woche", "monat", "liste"];

const HOUR = 48; // Pixel pro Stunde
const PX = HOUR / 60;

// Schrift auf der Terminfarbe: hell oder dunkel, je nachdem was lesbar ist
function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#ffffff";
  const n = parseInt(m[1], 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.64 ? "#1f1f1f" : "#ffffff";
}
const vars = (ev: { color: string }) => ({ "--c": ev.color, "--fg": textOn(ev.color) }) as React.CSSProperties;
const state = (ev: CalEvent) =>
  `${ev.response === "declined" ? " is-declined" : ev.response === "needsAction" ? " is-open" : ev.response === "tentative" ? " is-tentative" : ""}${ev.person ? " is-person" : ""}${ev.primary ? " is-mine" : ""}`;
const label = (ev: CalEvent) => (ev.person ? `${ev.calendarName}: ${ev.title}` : ev.title);
const rememberView = (v: KalView) => {
  document.cookie = `${KAL_VIEW_COOKIE}=${v}; path=/; max-age=31536000; samesite=lax`;
};

const Chevron = ({ dir }: { dir: "l" | "r" }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === "l" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
  </svg>
);

// Burger-Menü wie im Google Kalender: Ansicht, Kalender ein- und ausblenden, Einstellungen
function CalMenu(p: { view: KalView; views: Record<KalView, string>; calendars: CalendarInfo[]; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const own = p.calendars.filter((c) => !c.person);
  const persons = p.calendars.filter((c) => c.person);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && p.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);

  const toggle = (fn: () => Promise<void>) =>
    start(async () => {
      await fn();
      router.refresh();
    });

  return (
    <div className="os-drawer-backdrop is-left" onClick={p.onClose}>
      <nav className="os-calmenu" aria-label="Kalender-Menü" onClick={(e) => e.stopPropagation()}>
        <div className="os-calmenu-head">
          <strong>Kalender</strong>
          <button type="button" className="os-mini-btn" aria-label="Menü schließen" onClick={p.onClose}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <div className="os-calmenu-group">
          {VIEW_ORDER.map((v) => (
            <Link
              key={v}
              href={p.views[v]}
              className="os-calmenu-item"
              aria-current={p.view === v ? "page" : undefined}
              onClick={() => {
                rememberView(v);
                p.onClose();
              }}
            >
              {VIEW_LABEL[v]}
            </Link>
          ))}
        </div>
        <div className="os-calmenu-group" style={{ opacity: pending ? 0.6 : 1 }}>
          <span className="os-calmenu-label">Meine Kalender</span>
          {own.map((c) => (
            <label key={c.id} className="os-calmenu-check">
              <input type="checkbox" checked={c.shown} onChange={(e) => toggle(() => setCalendarShown(c.id, e.target.checked))} style={{ accentColor: c.color }} />
              <span>{c.name}</span>
            </label>
          ))}
          {persons.length > 0 && <span className="os-calmenu-label">Andere einblenden</span>}
          {persons.map((c) => (
            <label key={c.id} className="os-calmenu-check">
              <input type="checkbox" checked={c.overlay} onChange={(e) => toggle(() => setOverlay(c.id, e.target.checked))} style={{ accentColor: c.color }} />
              <span>{c.name}</span>
            </label>
          ))}
        </div>
        <div className="os-calmenu-group">
          <Link href="/einstellungen/kalender" className="os-calmenu-item" onClick={p.onClose}>Einstellungen</Link>
        </div>
      </nav>
    </div>
  );
}

// Wie Google: Hat der Termin Gäste, entscheidest du, ob sie eine Mail mit der neuen Zeit bekommen
function MoveAsk(p: { ev: CalEvent; onAnswer: (notify: boolean | null) => void }) {
  const { onAnswer } = p;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onAnswer(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onAnswer]);
  return (
    <div className="os-dialog-wrap" onClick={() => onAnswer(null)}>
      <div className="os-dialog" role="dialog" aria-modal="true" aria-labelledby="mv-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="mv-title" style={{ margin: 0, fontSize: 20, letterSpacing: "-0.02em", lineHeight: 1.25 }}>Gäste informieren?</h2>
        <p style={{ margin: 0, fontSize: 14 }}>
          „{p.ev.title}“ hat {p.ev.guests === 1 ? "einen Gast" : `${p.ev.guests} Gäste`}. Sollen sie eine Mail mit der neuen Zeit bekommen?
        </p>
        <div className="os-dialog-row" style={{ alignItems: "center" }}>
          <button type="button" className="os-next-btn is-md" onClick={() => onAnswer(null)}>Abbrechen</button>
          <span style={{ flex: 1 }} />
          <button type="button" className="os-next-btn is-md" onClick={() => onAnswer(false)}>Nicht senden</button>
          <button type="button" className="os-btn" onClick={() => onAnswer(true)}>Senden</button>
        </div>
      </div>
    </div>
  );
}

export function CalendarView(p: Props) {
  const router = useRouter();
  const [open, setOpen] = useState<CalEvent | null>(null);
  const [draft, setDraft] = useState<NewEventDraft | null>(null);
  const [menu, setMenu] = useState(false);
  const [pending, startTransition] = useTransition();
  const [, startMove] = useTransition();
  const [ask, setAsk] = useState<{ ev: CalEvent; change: MoveChange } | null>(null);
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const monthRef = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const persons = p.calendars.filter((c) => c.person);
  const firstDay = p.days[0]?.iso ?? "";
  const nowTs = new Date(p.now).getTime();
  const isPast = (ev: CalEvent) => !ev.allDay && new Date(ev.end).getTime() < nowTs;
  const grid = p.view === "tag" || p.view === "3tage" || p.view === "woche";

  function flash(text: string, error = false) {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ text, error });
    toastTimer.current = window.setTimeout(() => setToast(null), error ? 6000 : 3500);
  }

  async function save(ev: CalEvent, change: MoveChange, notify: boolean) {
    // Kalender ändert sich bewusst nie offline (11.11.2026)
    let r: Awaited<ReturnType<typeof moveCalendarEvent>>;
    try {
      if (!isOnline()) throw new TypeError("offline");
      r = await moveCalendarEvent({ calendarId: ev.calendarId, eventId: ev.id, ...change, notify });
    } catch {
      r = { ok: false, error: CAL_OFFLINE };
    }
    if (!r.ok) {
      drag.clear();
      flash(r.error, true);
      return;
    }
    if (ev.recurring) flash("Nur dieser eine Termin der Serie ist verschoben.");
    // Neue Daten und Vorschau zusammen tauschen, damit der Termin nicht kurz zurückspringt
    startMove(() => {
      router.refresh();
      drag.clear();
    });
  }

  const drag = useCalDrag({
    days: p.days.map((d) => d.iso),
    px: PX,
    body: bodyRef,
    month: monthRef,
    scroller: scrollRef,
    onDrop: (ev, change) => (ev.guests > 0 ? setAsk({ ev, change }) : void save(ev, change, false)),
  });
  const pv = drag.preview;
  // Klasse für den Termin, der gerade gezogen oder gespeichert wird
  const lifted = (ev: CalEvent) => (pv?.key === evKey(ev) ? (pv.saving ? " is-moved" : " is-lifted") : "");
  const movable = (ev: CalEvent) => (ev.movable ? " is-movable" : "");

  // Beim Öffnen dorthin scrollen, wo etwas passiert: heute zur aktuellen Uhrzeit, sonst zum ersten Termin
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !grid) return;
    const target = p.nowMin !== null ? p.nowMin - 120 : Math.min(p.firstMin, 8 * 60) - 30;
    el.scrollTop = Math.max(0, target * PX);
  }, [firstDay, p.nowMin, p.firstMin, grid]);

  // Wischen nach links oder rechts blättert weiter oder zurück
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => {
      touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = touch.current;
      touch.current = null;
      if (!s || drag.busy()) return;
      const dx = e.changedTouches[0].clientX - s.x;
      const dy = e.changedTouches[0].clientY - s.y;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) router.push(dx < 0 ? p.nav.next : p.nav.prev);
    },
  };

  function toggle(id: string, on: boolean) {
    startTransition(async () => {
      await setOverlay(id, on);
      router.refresh();
    });
  }

  function newAt(date: string, minutes: number) {
    if (!isOnline()) return flash(CAL_OFFLINE, true);
    const start = Math.min(Math.floor(minutes / 30) * 30, 23 * 60);
    setDraft({ date, start: hhmm(start), end: hhmm(Math.min(start + 60, 23 * 60 + 59)) });
  }
  const newNow = () => newAt(p.days.find((d) => d.isToday)?.iso ?? (p.view === "monat" ? p.days[10]?.iso : firstDay) ?? firstDay, (p.nowMin ?? 9 * 60) + 30);

  return (
    <>
      <div className="os-cal-toolbar">
        <button type="button" className="os-round-btn" aria-label="Kalender-Menü öffnen" aria-expanded={menu} onClick={() => setMenu(true)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
        <span className="os-tb-sep os-only-desk" aria-hidden="true" />
        <strong className="os-cal-title os-only-mobile">{p.title}</strong>
        <div className="os-cal-nav">
          <Link className="os-round-btn" href={p.nav.prev} aria-label="Zurück"><Chevron dir="l" /></Link>
          <Link className="os-pill-link os-only-desk" href={p.nav.today}>Heute</Link>
          <Link className="os-round-btn" href={p.nav.next} aria-label="Weiter"><Chevron dir="r" /></Link>
          <Link className="os-round-btn os-today-btn os-only-mobile" href={p.nav.today} aria-label="Heute">{p.todayNum}</Link>
        </div>
        <strong className="os-cal-range os-only-desk">{p.range}</strong>
        <span className="os-tb-sep os-only-desk" aria-hidden="true" />
        <div className="os-seg os-only-desk" role="group" aria-label="Ansicht">
          {VIEW_ORDER.map((v) => (
            <Link key={v} href={p.nav.views[v]} aria-current={p.view === v ? "page" : undefined} onClick={() => rememberView(v)}>
              {VIEW_LABEL[v]}
            </Link>
          ))}
        </div>
        {persons.length > 0 && <span className="os-tb-sep os-tb-persons os-only-desk" aria-hidden="true" />}
        {persons.length > 0 && (
          <div className="os-chips os-only-desk" role="group" aria-label="Kalender anderer einblenden" style={{ opacity: pending ? 0.6 : 1 }}>
            {persons.map((c) => (
              <button key={c.id} type="button" className="os-chip" aria-pressed={c.overlay} onClick={() => toggle(c.id, !c.overlay)} title={c.overlay ? `${c.name} ausblenden` : `${c.name} einblenden`}>
                <span className="os-dot-c" style={{ "--c": c.color } as React.CSSProperties} />
                {c.name}
              </button>
            ))}
          </div>
        )}
        <span className="os-only-desk" style={{ flex: 1 }} />
        <button type="button" className="os-btn os-only-desk" onClick={newNow}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          Termin
        </button>
        <button type="button" className="os-round-btn os-only-mobile" aria-label="Neuer Termin" onClick={newNow}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      </div>

      {p.failed.length > 0 && (
        <p className="os-error" role="alert" style={{ margin: "0 8px" }}>
          Nicht geladen: {p.failed.join(", ")}. Google hat für diese Kalender keine Termine geliefert.
        </p>
      )}

      {grid && (
        <section className={`os-card os-cal-wrap${p.days.length === 7 ? " is-week" : ""}`} aria-label="Kalender" style={{ "--days": p.days.length } as React.CSSProperties} {...swipe}>
          <div className="os-cal-scroll" ref={scrollRef}>
            <div className="os-cal-head">
              <div className="os-cal-grid">
                <div />
                <div />
                {p.days.map((d) => (
                  <Link key={d.iso} href={p.nav.views.tag.replace(/d=[\d-]+/, `d=${d.iso}`)} onClick={() => rememberView("tag")} className={`os-cal-dayhead${d.isToday ? " is-today" : ""}`}>
                    <span>{d.weekday}</span>
                    <strong>{d.day}</strong>
                  </Link>
                ))}
              </div>
              <div className="os-cal-grid os-cal-allrow">
                <div className="os-cal-tz is-home" title={`${p.home.land}, ${p.home.offset}`}>
                  <span aria-hidden="true">{p.home.flag}</span>
                  <small>{p.home.offset}</small>
                </div>
                <div className="os-cal-tz is-local" title={`${p.local.land}, ${p.local.offset}, darunter grau ${p.home.land}`}>
                  <span aria-hidden="true">{p.local.flag}</span>
                  <small>{p.local.offset}</small>
                  <small className="os-tz-home" aria-hidden="true">{p.home.flag} grau</small>
                </div>
                <div className="os-cal-bars" style={{ gridTemplateRows: p.barLanes ? `repeat(${p.barLanes}, auto)` : undefined }}>
                  {p.bars.map((b) => {
                    const n = p.days.length;
                    const shift = pv?.kind === "bar" && pv.key === evKey(b.ev) ? pv.delta : 0;
                    const from = Math.min(n - 1, Math.max(0, b.from + shift));
                    const to = Math.min(n - 1, Math.max(0, b.to + shift));
                    return (
                      <button
                        key={`${b.ev.calendarId}-${b.ev.id}`}
                        type="button"
                        className={`os-cal-bar${state(b.ev)}${b.contLeft ? " cont-left" : ""}${b.contRight ? " cont-right" : ""}${movable(b.ev)}${pv?.kind === "bar" && pv.key === evKey(b.ev) && !pv.saving ? " is-lifted" : ""}`}
                        style={{ ...vars(b.ev), gridColumn: `${from + 1} / ${to + 2}`, gridRow: b.lane + 1 }}
                        onPointerDown={(e) => drag.start(e, "bar", b.ev)}
                        onClick={() => drag.clickOk() && setOpen(b.ev)}
                        title={label(b.ev)}
                      >
                        {label(b.ev)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="os-cal-grid os-cal-body" ref={bodyRef}>
              <div className="os-cal-hours is-home" aria-hidden="true">
                {p.homeClock.map((t, h) => (h === 0 ? null : <span key={h} style={{ top: h * HOUR }}>{t}</span>))}
              </div>
              <div className="os-cal-hours" aria-hidden="true">
                {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
                  <span key={h} style={{ top: h * HOUR }}>
                    {String(h).padStart(2, "0")}:00
                    <small>{p.homeClock[h]}</small>
                  </span>
                ))}
              </div>
              {p.cols.map((c, i) => (
                <div
                  key={c.iso}
                  data-col
                  className="os-cal-col"
                  style={{ height: 24 * HOUR, backgroundSize: `100% ${HOUR}px` }}
                  onClick={(e) => {
                    if (e.target !== e.currentTarget) return;
                    newAt(c.iso, (e.clientY - e.currentTarget.getBoundingClientRect().top) / PX);
                  }}
                  title="Klicken, um hier einen Termin anzulegen"
                >
                  {c.timed.map(({ ev, startMin, endMin, lane, lanes }) => {
                    const h = Math.max(endMin - startMin, 20) * PX - 2;
                    const endsHere = new Date(ev.end).getTime() <= fromZoned(addDays(c.iso, 1)).getTime();
                    const seg = { day: i, startMin, endMin };
                    return (
                      <button
                        key={`${ev.calendarId}-${ev.id}-${c.iso}`}
                        type="button"
                        className={`os-cal-ev${state(ev)}${movable(ev)}${lifted(ev)}`}
                        onPointerDown={(e) => drag.start(e, "time", ev, seg)}
                        style={{
                          ...vars(ev),
                          top: startMin * PX,
                          height: h,
                          left: `calc(${(lane * 100) / lanes}% + 1px)`,
                          width: `calc(${100 / lanes}% - 3px)`,
                        }}
                        onClick={() => drag.clickOk() && setOpen(ev)}
                        title={`${label(ev)}, ${eventTimeLabel(ev)}`}
                      >
                        {h < 30 ? (
                          <span className="os-cal-ev-line">
                            <strong>{label(ev)}</strong>, {hhmm(startMin)}
                          </span>
                        ) : (
                          <>
                            <strong>{label(ev)}</strong>
                            <span className="os-cal-ev-time">{hhmm(startMin)} bis {hhmm(endMin)}</span>
                            {h >= 64 && ev.location && <span className="os-cal-ev-loc">{ev.location}</span>}
                          </>
                        )}
                        {ev.movable && endsHere && (
                          <span
                            className="os-cal-ev-resize"
                            aria-hidden="true"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              drag.start(e, "resize", ev, seg);
                            }}
                          />
                        )}
                      </button>
                    );
                  })}
                  {pv && (pv.kind === "time" || pv.kind === "resize") && pv.day === i && (
                    <div
                      className={`os-cal-ev is-ghost${state(pv.ev)}${pv.saving ? " is-saving" : ""}`}
                      style={{ ...vars(pv.ev), top: pv.startMin * PX, height: Math.max(pv.endMin - pv.startMin, 20) * PX - 2, left: 1, width: "calc(100% - 3px)" }}
                      aria-hidden="true"
                    >
                      {(pv.endMin - pv.startMin) * PX < 30 ? (
                        <span className="os-cal-ev-line">
                          <strong>{label(pv.ev)}</strong>, {hhmm(pv.startMin)}
                        </span>
                      ) : (
                        <>
                          <strong>{label(pv.ev)}</strong>
                          <span className="os-cal-ev-time">{hhmm(pv.startMin)} bis {hhmm(pv.endMin)}</span>
                        </>
                      )}
                    </div>
                  )}
                  {p.days[i]?.isToday && p.nowMin !== null && <div className="os-cal-now" style={{ top: p.nowMin * PX }} aria-hidden="true" />}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {p.view === "monat" && (
        <section className="os-card os-month" aria-label="Monat" {...swipe}>
          <div className="os-month-grid" ref={monthRef}>
            {p.days.slice(0, 7).map((d) => (
              <span key={d.iso} className="os-month-wd">{d.weekday}</span>
            ))}
            {p.cols.map((c, i) => {
              const d = p.days[i];
              const items = [...c.allDay, ...c.timed.map((t) => t.ev)].filter((ev) => ev.response !== "declined");
              const shown = items.slice(0, 3);
              return (
                <div key={c.iso} data-cell className={`os-month-cell${d.otherMonth ? " is-other" : ""}${pv?.kind === "month" && pv.day === i && pv.day !== pv.from && !pv.saving ? " is-drop" : ""}`}>
                  <Link href={p.nav.views.tag.replace(/d=[\d-]+/, `d=${c.iso}`)} onClick={() => rememberView("tag")} className={`os-month-day${d.isToday ? " is-today" : ""}`}>
                    {d.day}
                  </Link>
                  {shown.map((ev) => (
                    <button
                      key={`${ev.calendarId}-${ev.id}`}
                      type="button"
                      className={`os-month-ev${ev.allDay ? " is-allday" : ""}${state(ev)}${movable(ev)}${pv?.kind === "month" && pv.day !== pv.from ? lifted(ev) : ""}`}
                      style={vars(ev)}
                      onPointerDown={(e) => drag.start(e, "month", ev, { day: i, startMin: 0, endMin: 0 })}
                      onClick={() => drag.clickOk() && setOpen(ev)}
                      title={`${label(ev)}, ${eventTimeLabel(ev)}`}
                    >
                      {!ev.allDay && <span className="os-dot-c" style={{ "--c": ev.color } as React.CSSProperties} />}
                      <span className="os-month-ev-text">{label(ev)}</span>
                    </button>
                  ))}
                  {pv?.kind === "month" && pv.day === i && pv.day !== pv.from && (
                    <div className={`os-month-ev is-ghost${pv.ev.allDay ? " is-allday" : ""}${state(pv.ev)}${pv.saving ? " is-saving" : ""}`} style={vars(pv.ev)} aria-hidden="true">
                      {!pv.ev.allDay && <span className="os-dot-c" style={{ "--c": pv.ev.color } as React.CSSProperties} />}
                      <span className="os-month-ev-text">{label(pv.ev)}</span>
                    </div>
                  )}
                  {items.length > 3 && (
                    <Link href={p.nav.views.tag.replace(/d=[\d-]+/, `d=${c.iso}`)} onClick={() => rememberView("tag")} className="os-month-more">
                      +{items.length - 3} weitere
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {p.view === "liste" && (
        <section className="os-card os-agenda" aria-label="Termine als Liste" {...swipe}>
          {p.cols.map((c, i) => {
            const items = [...c.allDay, ...c.timed.map((t) => t.ev)];
            return (
              <div key={c.iso} className="os-agenda-day">
                <h3 className="os-agenda-head">
                  {p.days[i].weekday} {p.days[i].day}.{p.days[i].isToday && <span className="os-pill">Heute</span>}
                </h3>
                {items.length === 0 ? (
                  <p className="os-card-meta" style={{ margin: 0 }}>Keine Termine</p>
                ) : (
                  items.map((ev) => (
                    <button
                      key={`${ev.calendarId}-${ev.id}`}
                      type="button"
                      className={`os-agenda-ev${isPast(ev) ? " is-past" : ""}${ev.response === "declined" ? " is-declined" : ""}`}
                      onClick={() => setOpen(ev)}
                    >
                      <span className="os-agenda-time">{eventTimeLabel(ev).split(",")[0]}</span>
                      <span className="os-dot-c" style={{ "--c": ev.color } as React.CSSProperties} />
                      <span style={{ minWidth: 0 }}>
                        <span className="os-agenda-title">{ev.title}</span>
                        {ev.person && <span className="os-card-meta"> · {ev.calendarName}</span>}
                      </span>
                    </button>
                  ))
                )}
              </div>
            );
          })}
        </section>
      )}

      {menu && <CalMenu view={p.view} views={p.nav.views} calendars={p.calendars} onClose={() => setMenu(false)} />}
      {open && <EventDialog ev={open} onClose={() => setOpen(null)} />}
      {draft && <NewEventDialog draft={draft} calendars={p.calendars} onClose={() => setDraft(null)} />}
      {ask && (
        <MoveAsk
          ev={ask.ev}
          onAnswer={(notify) => {
            const a = ask;
            setAsk(null);
            if (notify === null) drag.clear();
            else void save(a.ev, a.change, notify);
          }}
        />
      )}
      {toast && (
        <div className={`os-cal-toast${toast.error ? " is-error" : ""}`} role={toast.error ? "alert" : "status"}>
          {toast.text}
        </div>
      )}
    </>
  );
}
