"use client";

// Zeit loggen wie bei Quest (27.11.2026): Woche als Kalender, Fokus-Blöcke nachträglich aufziehen,
// verschieben, in der Länge ziehen und einer Aufgabe zuordnen. Google-Termine liegen blass dahinter und lassen
// sich per Klick als Fokuszeit übernehmen. Jeder Block ist ein Abschnitt in focus_sessions, zählt also in
// Auswertung, Startseite und Wochenrückblick mit.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { deleteFocus, saveFocusBlock } from "@/app/(app)/fokus-actions";
import { dur } from "@/lib/dauer";
import { colorKey, colorStyle } from "@/lib/farben";
import { addDays } from "@/lib/format";
import { dayParts, fromZoned, hhmm, isoWeek, weekStart, zoned } from "@/lib/zeit";

export type LogTask = { id: number; title: string; project: string | null; color: string | null; done: boolean };
export type LogEvent = { id: string; title: string; start: string; end: string };
type Block = {
  id: number;
  title: string;
  taskId: number | null;
  projectId: number | null;
  start: string;
  end: string;
  color: string | null;
  label: string | null;
  note: string;
};
type Draft = { id: number | null; date: string; startMin: number; endMin: number; taskId: number | null; projectId: number | null; title: string; note: string };

const HOUR = 48; // px je Stunde
const SNAP = 15; // Minuten
const PX = HOUR / 60;

const snap = (m: number) => Math.round(m / SNAP) * SNAP;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// Lage eines Zeitraums an einem Tag (Minuten 0 bis 1440), null wenn er den Tag nicht berührt
function onDay(day: string, startIso: string, endIso: string): { top: number; bottom: number } | null {
  const s = zoned(new Date(startIso));
  const e = zoned(new Date(endIso));
  if (s.date > day || e.date < day) return null;
  const top = s.date < day ? 0 : s.minutes;
  const bottom = e.date > day ? 1440 : e.minutes;
  return bottom > top ? { top, bottom } : null;
}

export function FocusLog(props: {
  week: string;
  today: string;
  sessions: Block[];
  running: string | null;
  tasks: LogTask[];
  projects: { id: number; title: string }[];
  events: LogEvent[];
  calendarNote: string | null;
}) {
  const { week, today, tasks, projects, events } = props;
  const router = useRouter();
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  const [blocks, setBlocks] = useState(props.sessions);
  // Neue Daten vom Server (nach Speichern oder Live-Änderung) übernehmen
  const [seen, setSeen] = useState(props.sessions);
  if (seen !== props.sessions) {
    setSeen(props.sessions);
    setBlocks(props.sessions);
  }
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ kind: "neu" | "move" | "size"; id: number | null; day: string; a: number; b: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const cols = useRef<(HTMLDivElement | null)[]>([]);
  const [nowMin, setNowMin] = useState(() => zoned(new Date()));

  useEffect(() => {
    const t = setInterval(() => setNowMin(zoned(new Date())), 60_000);
    return () => clearInterval(t);
  }, []);

  // Beim Öffnen zum Arbeitstag scrollen: frühester Block der Woche oder 7 Uhr
  useEffect(() => {
    const first = Math.min(7 * 60, ...props.sessions.map((b) => zoned(new Date(b.start)).minutes));
    const el = scroller.current;
    if (!el) return;
    // Am Handy passt die Woche nicht in die Breite: zum heutigen Tag scrollen
    const ti = days.indexOf(today);
    const col = ti > 0 ? cols.current[ti] : null;
    el.scrollTo({ top: Math.max(0, (first - 30) * PX), left: col && el.scrollWidth > el.clientWidth ? col.offsetLeft - 52 : 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(t);
  }, [error]);

  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const dayTotal = (day: string) =>
    blocks.reduce((sum, b) => {
      const p = onDay(day, b.start, b.end);
      return sum + (p ? (p.bottom - p.top) * 60 : 0);
    }, 0);
  const weekTotal = days.reduce((s, d) => s + dayTotal(d), 0);

  // Grenze: nichts in der Zukunft
  const maxMin = (day: string) => (day < nowMin.date ? 1440 : day === nowMin.date ? nowMin.minutes : 0);

  function minuteAt(day: number, clientY: number): number {
    const col = cols.current[day];
    if (!col) return 0;
    const r = col.getBoundingClientRect();
    return clamp((clientY - r.top) / PX, 0, 1440);
  }
  function dayAt(clientX: number, fallback: number): number {
    const i = cols.current.findIndex((c) => {
      if (!c) return false;
      const r = c.getBoundingClientRect();
      return clientX >= r.left && clientX < r.right;
    });
    return i < 0 ? fallback : i;
  }

  async function persist(b: Block, start: Date, end: Date) {
    const before = blocks;
    setBlocks((xs) => xs.map((x) => (x.id === b.id ? { ...x, start: start.toISOString(), end: end.toISOString() } : x)));
    const r = await saveFocusBlock({ id: b.id, start: start.toISOString(), end: end.toISOString(), taskId: b.taskId, projectId: b.projectId, title: b.taskId || b.projectId ? undefined : b.title, note: b.note });
    if (!r.ok) {
      setBlocks(before);
      setError(r.error);
    }
    router.refresh();
  }

  // Ziehen im leeren Raster: neuen Block aufziehen. Ein Klick ohne Ziehen legt eine Stunde an.
  function onColumnDown(e: React.PointerEvent, di: number) {
    if (e.button !== 0 || (e.target as HTMLElement).closest(".os-fl-block, .os-fl-ev")) return;
    const day = days[di];
    if (maxMin(day) === 0) return setError("Das liegt in der Zukunft");
    const start = Math.floor(minuteAt(di, e.clientY) / SNAP) * SNAP;
    if (e.pointerType === "touch") {
      openNew(day, start, start + 60);
      return;
    }
    const y0 = e.clientY;
    let moved = false;
    setDrag({ kind: "neu", id: null, day, a: start, b: start + SNAP });
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientY - y0) > 4) moved = true;
      const m = snap(minuteAt(di, ev.clientY));
      const a = Math.min(start, m);
      const b = Math.max(start + SNAP, m);
      setDrag({ kind: "neu", id: null, day, a, b: Math.min(b, Math.max(a + SNAP, maxMin(day))) });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      if (!moved) return openNew(day, start, start + 60);
      const m = snap(minuteAt(di, ev.clientY));
      openNew(day, Math.min(start, m), Math.max(start + SNAP, m));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function openNew(day: string, a: number, b: number, preset?: Partial<Draft>) {
    const lim = maxMin(day);
    const end = Math.min(b, lim);
    const start = Math.min(a, Math.max(0, end - SNAP));
    setDraft({ id: null, date: day, startMin: start, endMin: Math.max(start + 1, end), taskId: null, projectId: null, title: "", note: "", ...preset });
  }

  function openBlock(b: Block) {
    const s = zoned(new Date(b.start));
    const e = zoned(new Date(b.end));
    setDraft({
      id: b.id,
      date: s.date,
      startMin: s.minutes,
      endMin: e.date > s.date ? 1440 : e.minutes,
      taskId: b.taskId,
      projectId: b.taskId ? null : b.projectId,
      title: b.taskId || b.projectId ? "" : b.title,
      note: b.note,
    });
  }

  // Bestehenden Block verschieben (auch auf einen anderen Tag) oder unten in der Länge ziehen
  function onBlockDown(e: React.PointerEvent, b: Block, di: number, kind: "move" | "size") {
    if (e.button !== 0 || e.pointerType === "touch") return;
    e.stopPropagation();
    const s = zoned(new Date(b.start));
    const len = Math.round((new Date(b.end).getTime() - new Date(b.start).getTime()) / 60_000);
    const y0 = e.clientY;
    const x0 = e.clientX;
    const grab = minuteAt(di, e.clientY) - s.minutes;
    let moved = false;
    let last: { day: string; a: number; b: number } | null = null;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientY - y0) < 4 && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      if (kind === "size") {
        const end = clamp(snap(minuteAt(di, ev.clientY)), s.minutes + SNAP, maxMin(s.date) || s.minutes + SNAP);
        last = { day: s.date, a: s.minutes, b: end };
      } else {
        const ni = dayAt(ev.clientX, di);
        const day = days[ni];
        const start = clamp(snap(minuteAt(ni, ev.clientY) - grab), 0, 1440 - len);
        last = { day, a: start, b: start + len };
      }
      setDrag({ kind, id: b.id, ...last });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDrag(null);
      if (!moved || !last) return openBlock(b);
      void persist(b, fromZoned(last.day, last.a), fromZoned(last.day, last.b));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  // Google-Termin als Fokuszeit übernehmen: passende Aufgabe vorschlagen, wenn der Titel passt
  function takeEvent(ev: LogEvent) {
    const s = zoned(new Date(ev.start));
    const e = zoned(new Date(ev.end));
    const words = ev.title.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
    const match = tasks.find((t) => !t.done && words.length > 0 && words.every((w) => t.title.toLowerCase().includes(w)));
    openNew(s.date, s.minutes, e.date > s.date ? 1440 : e.minutes, { taskId: match?.id ?? null, title: match ? "" : ev.title });
  }

  const weekLabel = `KW ${isoWeek(week)} · ${dayParts(week).day}. bis ${dayParts(addDays(week, 6)).long.replace(/^\S+ /, "")}`;

  return (
    <section className="os-card os-fl" aria-label="Fokuszeit loggen">
      <div className="os-fl-head">
        <div className="os-fl-nav">
          <Link className="os-round-btn" href={`/fokus?tab=loggen&woche=${addDays(week, -7)}`} aria-label="Vorige Woche">‹</Link>
          <Link className="os-round-btn" href={`/fokus?tab=loggen&woche=${addDays(week, 7)}`} aria-label="Nächste Woche">›</Link>
          {week !== weekStart(today) && <Link className="os-btn is-ghost is-sm" href="/fokus?tab=loggen">Heute</Link>}
          <h2 className="os-card-title" style={{ margin: 0 }}>{weekLabel}</h2>
        </div>
        <div className="os-fl-meta">
          <span className="os-tile-count">{dur(weekTotal)}</span>
          <span className="os-card-meta os-fl-hint">Im Raster ziehen zum Eintragen, Blöcke verschieben oder unten länger ziehen.</span>
          <span className="os-card-meta os-fl-hint-touch">Tippe auf eine Uhrzeit zum Eintragen.</span>
        </div>
      </div>
      {props.calendarNote && <p className="os-card-meta" style={{ margin: 0 }}>{props.calendarNote} Termine erscheinen sonst blass im Hintergrund.</p>}

      <div className="os-fl-scroll" ref={scroller}>
        <div className="os-fl-days" aria-hidden="true">
          <span />
          {days.map((d) => (
            <span key={d} className={`os-fl-day${d === today ? " is-today" : ""}`}>
              <b>{dayParts(d).weekday} {dayParts(d).day}</b>
              <small>{dayTotal(d) ? dur(dayTotal(d)) : "·"}</small>
            </span>
          ))}
        </div>

        <div className="os-fl-grid" style={{ height: 24 * HOUR }}>
          <div className="os-fl-hours">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} style={{ top: h * HOUR }}>{h ? `${String(h).padStart(2, "0")}:00` : ""}</span>
            ))}
          </div>
          {days.map((day, di) => {
            const lim = maxMin(day);
            return (
              <div key={day} className="os-fl-col" ref={(el) => { cols.current[di] = el; }} onPointerDown={(e) => onColumnDown(e, di)}>
                {lim < 1440 && <div className="os-fl-future" style={{ top: lim * PX }} />}
                {day === nowMin.date && <div className="os-fl-now" style={{ top: nowMin.minutes * PX }} />}
                {events.map((ev) => {
                  const p = onDay(day, ev.start, ev.end);
                  if (!p) return null;
                  return (
                    <button
                      key={`${ev.id}-${day}`}
                      type="button"
                      className="os-fl-ev"
                      style={{ top: p.top * PX, height: Math.max(14, (p.bottom - p.top) * PX - 2) }}
                      title={`${ev.title}: als Fokuszeit übernehmen`}
                      onClick={() => takeEvent(ev)}
                    >
                      {ev.title}
                    </button>
                  );
                })}
                {blocks.map((b) => {
                  const p = drag && drag.id === b.id ? null : onDay(day, b.start, b.end);
                  if (!p) return null;
                  const t = b.taskId ? taskById.get(b.taskId) : null;
                  const color = b.color ?? t?.color ?? null;
                  const h = (p.bottom - p.top) * PX;
                  return (
                    <div
                      key={`${b.id}-${day}`}
                      role="button"
                      tabIndex={0}
                      className="os-fl-block"
                      data-color={colorKey(color) ?? "meer"}
                      style={{ top: p.top * PX, height: Math.max(14, h - 2), ...colorStyle(color) }}
                      onPointerDown={(e) => onBlockDown(e, b, di, "move")}
                      onClick={(e) => { if ((e.nativeEvent as PointerEvent).pointerType === "touch") openBlock(b); }}
                      onKeyDown={(e) => { if (e.key === "Enter") openBlock(b); }}
                      title={`${b.title} · ${hhmm(p.top)} bis ${hhmm(p.bottom)}`}
                    >
                      <span className="os-fl-block-title">{b.title}</span>
                      {h > 34 && <span className="os-fl-block-time">{hhmm(p.top)} bis {hhmm(p.bottom)} · {dur((p.bottom - p.top) * 60)}</span>}
                      <span className="os-fl-handle" onPointerDown={(e) => onBlockDown(e, b, di, "size")} />
                    </div>
                  );
                })}
                {props.running && onDay(day, props.running, new Date().toISOString()) && (() => {
                  const p = onDay(day, props.running as string, new Date().toISOString())!;
                  return <div className="os-fl-block is-running" data-color="meer" style={{ top: p.top * PX, height: Math.max(14, (p.bottom - p.top) * PX - 2) }}><span className="os-fl-block-title">Läuft gerade</span></div>;
                })()}
                {drag && drag.day === day && (
                  <div className="os-fl-block is-draft" data-color="meer" style={{ top: drag.a * PX, height: Math.max(14, (drag.b - drag.a) * PX - 2) }}>
                    <span className="os-fl-block-time">{hhmm(drag.a)} bis {hhmm(drag.b)} · {dur((drag.b - drag.a) * 60)}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {error && <p className="os-fl-error" role="alert">{error}</p>}
      {draft && (
        <BlockDialog
          draft={draft}
          tasks={tasks}
          projects={projects}
          onClose={() => setDraft(null)}
          onSaved={() => { setDraft(null); router.refresh(); }}
        />
      )}
    </section>
  );
}

function BlockDialog(props: { draft: Draft; tasks: LogTask[]; projects: { id: number; title: string }[]; onClose: () => void; onSaved: () => void }) {
  const { tasks, projects, onClose, onSaved } = props;
  const [d, setD] = useState(props.draft);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    window.addEventListener("keydown", key);
    document.documentElement.classList.add("os-lock");
    return () => { window.removeEventListener("keydown", key); document.documentElement.classList.remove("os-lock"); };
  }, []);

  const task = d.taskId ? tasks.find((t) => t.id === d.taskId) ?? null : null;
  const q = query.trim().toLowerCase();
  const hits = (q ? tasks.filter((t) => t.title.toLowerCase().includes(q) || (t.project ?? "").toLowerCase().includes(q)) : tasks.filter((t) => !t.done)).slice(0, 8);
  const minutes = d.endMin - d.startMin;
  const toMin = (v: string) => { const [h, m] = v.split(":").map(Number); return h * 60 + m; };

  async function save() {
    setBusy(true);
    setError(null);
    const r = await saveFocusBlock({
      id: d.id,
      start: fromZoned(d.date, d.startMin).toISOString(),
      end: fromZoned(d.date, d.endMin).toISOString(),
      taskId: d.taskId,
      projectId: d.taskId ? null : d.projectId,
      title: d.taskId ? undefined : d.title,
      note: d.note,
    });
    setBusy(false);
    if (r.ok) onSaved();
    else setError(r.error);
  }
  async function remove() {
    if (!d.id) return;
    setBusy(true);
    const r = await deleteFocus(d.id);
    setBusy(false);
    if (r.ok) onSaved();
    else setError(r.error);
  }

  return (
    <div className="os-dialog-wrap" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="os-dialog os-fl-dialog" role="dialog" aria-modal="true" aria-label={d.id ? "Fokuszeit ändern" : "Fokuszeit eintragen"}>
        <h2 className="os-card-title" style={{ margin: 0 }}>{d.id ? "Fokuszeit ändern" : "Fokuszeit eintragen"}</h2>

        <div className="os-field">
          <label htmlFor="fl-task">Aufgabe</label>
          {task ? (
            <div className="os-fl-picked">
              <span className="os-col-dot" data-color={colorKey(task.color) ?? "grau"} style={colorStyle(task.color)} />
              <span className="os-tile-text">{task.title}{task.project ? <small> · {task.project}</small> : null}</span>
              <button type="button" className="os-btn is-ghost is-sm" onClick={() => setD({ ...d, taskId: null })}>Ändern</button>
            </div>
          ) : (
            <>
              <input id="fl-task" className="os-input" placeholder="Aufgabe suchen" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
              <ul className="os-fl-hits">
                {hits.map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => { setD({ ...d, taskId: t.id, projectId: null, title: "" }); setQuery(""); }}>
                      <span className="os-col-dot" data-color={colorKey(t.color) ?? "grau"} style={colorStyle(t.color)} />
                      <span className="os-tile-text">{t.title}</span>
                      <small>{t.done ? "erledigt" : t.project ?? ""}</small>
                    </button>
                  </li>
                ))}
                {!hits.length && <li className="os-card-meta">Keine Aufgabe gefunden.</li>}
              </ul>
              <div className="os-dialog-row">
                <select className="os-input" style={{ flex: "1 1 160px" }} value={d.projectId ?? ""} onChange={(e) => setD({ ...d, projectId: e.target.value ? Number(e.target.value) : null })} aria-label="Ohne Aufgabe: Projekt">
                  <option value="">Ohne Aufgabe: Projekt wählen</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
                <input className="os-input" style={{ flex: "2 1 200px" }} placeholder={d.projectId ? "Titel (optional)" : "Oder freier Titel"} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
              </div>
            </>
          )}
        </div>

        <div className="os-dialog-row">
          <div className="os-field" style={{ flex: "1 1 140px" }}>
            <label htmlFor="fl-date">Tag</label>
            <input id="fl-date" type="date" className="os-input" value={d.date} onChange={(e) => e.target.value && setD({ ...d, date: e.target.value })} />
          </div>
          <div className="os-field" style={{ flex: "1 1 100px" }}>
            <label htmlFor="fl-start">Von</label>
            <input id="fl-start" type="time" step={300} className="os-input" value={hhmm(d.startMin)} onChange={(e) => e.target.value && setD({ ...d, startMin: toMin(e.target.value), endMin: toMin(e.target.value) + minutes })} />
          </div>
          <div className="os-field" style={{ flex: "1 1 100px" }}>
            <label htmlFor="fl-end">Bis</label>
            <input id="fl-end" type="time" step={300} className="os-input" value={hhmm(d.endMin % 1440)} onChange={(e) => { if (!e.target.value) return; const m = toMin(e.target.value); setD({ ...d, endMin: m === 0 ? 1440 : m }); }} />
          </div>
        </div>
        <div className="os-fl-quick" aria-label="Dauer">
          <span className="os-card-meta">{minutes > 0 ? dur(minutes * 60) : "Ende vor Start"}</span>
          {[15, 30, 60, 90, 120, 180].map((m) => (
            <button key={m} type="button" className="os-chip" aria-pressed={minutes === m} onClick={() => setD({ ...d, endMin: Math.min(1440, d.startMin + m) })}>
              {m < 60 ? `${m} min` : `${m / 60} h`.replace(".5", ",5")}
            </button>
          ))}
        </div>

        <div className="os-field">
          <label htmlFor="fl-note">Notiz (optional)</label>
          <input id="fl-note" className="os-input" value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="Was hast du gemacht?" />
        </div>

        {error && <p className="os-fl-error" role="alert" style={{ position: "static" }}>{error}</p>}
        <div className="os-dialog-row" style={{ justifyContent: "space-between" }}>
          {d.id ? <button type="button" className="os-btn is-ghost" onClick={remove} disabled={busy}>Löschen</button> : <span />}
          <span className="os-dialog-row">
            <button type="button" className="os-btn is-ghost" onClick={onClose}>Abbrechen</button>
            <button type="button" className="os-btn" onClick={save} disabled={busy || minutes <= 0 || (!d.taskId && !d.projectId && !d.title.trim())}>Speichern</button>
          </span>
        </div>
      </div>
    </div>
  );
}
