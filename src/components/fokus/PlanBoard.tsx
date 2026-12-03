"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createTaskOffline, deleteTasksOffline, setPlanOrderOffline, setTaskDoneOffline, updateTaskOffline } from "@/lib/offline/actions";
import type { TaskPatch } from "@/app/(app)/actions";
import { clock } from "@/lib/dauer";
import { colorKey, colorStyle } from "@/lib/farben";
import { addDays } from "@/lib/format";
import type { PlanRange, PlanTask } from "@/lib/fokus-plan";
import { loadPlanDays } from "@/app/(app)/plan-actions";
import { dayParts, isoWeek, weekStart } from "@/lib/zeit";
import type { Area, Column, ProjectRef } from "@/lib/types";
import { CardQuickMenu, type CardAnchor } from "../tasks/CardQuickMenu";
import { TitleInput, type TitlePick } from "../tasks/TitleInput";
import { nextDay, useNextDayKey } from "../tasks/useNextDayKey";
import { toggleTimer, useTimer } from "./timer";

// Aufgaben auf Tage legen wie in Quest (17.11.2026), seit 23.11.2026 Ansicht „Planen“ auf der Tasks-Seite.
// „Eingeplant“ = Fälligkeitsdatum. Am Mac Karten zwischen den Tagen ziehen oder mit Cmd+D über der Karte einen Tag weiter,
// überall per Tipp auf die Karte: Tag wählen, Priorität, Fokus starten.

const BACKLOG = "offen";
const noop = () => () => {};

const Chev = ({ dir }: { dir: "l" | "r" }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === "l" ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} />
  </svg>
);
const Play = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
);

// Erledigte unten, dann die eigene Reihenfolge (Ziehen in der Spalte), ungeordnete danach nach Prio
function rank(a: PlanTask, b: PlanTask) {
  if (a.done !== b.done) return a.done ? 1 : -1;
  if (a.planOrder !== null && b.planOrder !== null && a.planOrder !== b.planOrder) return a.planOrder - b.planOrder;
  if ((a.planOrder === null) !== (b.planOrder === null)) return a.planOrder === null ? 1 : -1;
  return b.priority - a.priority || a.position - b.position || a.id - b.id;
}

function rangeLabel(days: string[]) {
  const f = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("de-DE", { ...o, timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
  return `KW ${isoWeek(days[0])} · ${f(days[0], { day: "numeric", month: "short" })} bis ${f(days[6], { day: "numeric", month: "short" })}`;
}

type BoardProps = { plan: PlanRange; today: string; focus: string; inboxColumn: number; projects: ProjectRef[]; areas: Area[]; columns: Column[] };

// Spalten, deren Karten im Wochenplan nicht stehen (siehe NOT_MINE in fokus-plan.ts, außer Erledigt)
const HIDDEN_ROLES = new Set(["claude", "night", "review"]);

// Endloser Streifen (27.11.2026): so viele Tage lädt ein Nachladen, und so nah am Rand (in Tagen) startet es
const CHUNK = 21;
const NEAR = 7;
// Ziehen an den Rand scrollt mit: Breite der Zone und höchstes Tempo (px pro Sekunde, ganz am Rand)
const EDGE = 110;
const SPEED = 1400;

function span(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 2000; d = addDays(d, 1)) out.push(d);
  return out;
}

// Stand vom Server mit nachgeladenen Tagen zusammenführen, gleiche Aufgabe nur einmal (neuere Quelle gewinnt)
function merge(base: PlanTask[], extra: PlanTask[]): PlanTask[] {
  const m = new Map(base.map((t) => [t.id, t]));
  for (const t of extra) m.set(t.id, t);
  return [...m.values()];
}

export function PlanBoard({ plan, today, focus, inboxColumn, projects, areas, columns }: BoardProps) {
  const router = useRouter();
  const fromProps = () => [...plan.tasks, ...plan.backlog];
  const [src, setSrc] = useState(plan);
  const [items, setItems] = useState<PlanTask[]>(fromProps);
  const [range, setRange] = useState({ from: plan.from, to: plan.to });
  // Neuer Stand vom Server (Live-Abgleich): übernehmen, nachgeladene Tage außerhalb davon gleich neu holen
  if (src !== plan) {
    setSrc(plan);
    setItems(fromProps());
    setRange((r) => ({ from: r.from < plan.from ? r.from : plan.from, to: r.to > plan.to ? r.to : plan.to }));
  }
  const rangeRef = useRef(range);
  useLayoutEffect(() => {
    rangeRef.current = range;
  }, [range]);
  useEffect(() => {
    const r = rangeRef.current;
    const parts: [string, string][] = [];
    if (r.from < plan.from) parts.push([r.from, addDays(plan.from, -1)]);
    if (r.to > plan.to) parts.push([addDays(plan.to, 1), r.to]);
    if (!parts.length) return;
    let live = true;
    void Promise.all(parts.map(([a, b]) => loadPlanDays(a, b)))
      .then((lists) => live && setItems((xs) => merge(xs, lists.flat())))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [plan]);

  const [menu, setMenu] = useState<number | null>(null);
  // Schnellmenü wie im Kanban (26.11.2026): Rechtsklick am Mac, lange drücken am Handy
  const [quick, setQuick] = useState<{ id: number; anchor: CardAnchor } | null>(null);
  const closeQuick = useCallback(() => setQuick(null), []);
  const quickTask = quick ? (items.find((t) => t.id === quick.id) ?? null) : null;
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [slot, setSlot] = useState<number | null>(null); // Einfügestelle in der Spalte unter der Maus (Index unter den offenen Karten)
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [visible, setVisible] = useState(focus); // erster sichtbarer Tag, für die Überschrift
  const scroller = useRef<HTMLDivElement>(null);
  const days = span(range.from, range.to);
  const anchor = plan.anchor;

  // Erster sichtbarer Tag rechts von „Offen“ (am Mac klebt „Offen“ links, am Handy scrollt es mit)
  const firstVisible = useCallback((): { el: HTMLElement; day: string } | null => {
    const box = scroller.current;
    if (!box) return null;
    const back = box.querySelector<HTMLElement>(".os-plan-col.is-backlog");
    const sticky = back && getComputedStyle(back).position === "sticky";
    const edge = sticky ? back.getBoundingClientRect().right : box.getBoundingClientRect().left;
    for (const el of box.querySelectorAll<HTMLElement>(".os-plan-col[data-day]")) {
      if (el.getBoundingClientRect().right > edge + 24) return { el, day: el.dataset.day! };
    }
    return null;
  }, []);

  const scrollToDay = useCallback((day: string, smooth: boolean) => {
    const box = scroller.current;
    const el = box?.querySelector<HTMLElement>(`.os-plan-col[data-day="${day}"]`);
    if (!box || !el) return false;
    const back = box.querySelector<HTMLElement>(".os-plan-col.is-backlog");
    const sticky = back && getComputedStyle(back).position === "sticky";
    const edge = sticky ? back.getBoundingClientRect().right + 12 : box.getBoundingClientRect().left + 8;
    box.scrollTo({ left: box.scrollLeft + el.getBoundingClientRect().left - edge, behavior: smooth ? "smooth" : "auto" });
    return true;
  }, []);

  // Beim Öffnen: heute (oder die Woche aus dem Link) vorn
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (opened.current) return;
    opened.current = true;
    scrollToDay(focus, false);
  }, [focus, scrollToDay]);

  // Nachladen. Vorne angefügte Tage dürfen die Ansicht nicht verschieben: der Tag, der vorher vorn stand, bleibt stehen.
  const loading = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const keep = useRef<{ day: string; left: number } | null>(null);
  const extend = useCallback(
    async (side: "left" | "right") => {
      if (loading.current[side]) return;
      loading.current[side] = true;
      const r = rangeRef.current;
      const a = side === "right" ? addDays(r.to, 1) : addDays(r.from, -CHUNK);
      const b = side === "right" ? addDays(r.to, CHUNK) : addDays(r.from, -1);
      try {
        const list = await loadPlanDays(a, b);
        if (side === "left") {
          const f = firstVisible();
          keep.current = f ? { day: f.day, left: f.el.getBoundingClientRect().left } : null;
        }
        setItems((xs) => merge(xs, list));
        const c = rangeRef.current;
        rangeRef.current = side === "right" ? { ...c, to: b > c.to ? b : c.to } : { ...c, from: a < c.from ? a : c.from };
        setRange((cur) => (side === "right" ? { ...cur, to: b > cur.to ? b : cur.to } : { ...cur, from: a < cur.from ? a : cur.from }));
      } catch {
        // offline oder kurz weg: beim nächsten Scrollen noch einmal
      } finally {
        loading.current[side] = false;
      }
    },
    [firstVisible],
  );
  useLayoutEffect(() => {
    const k = keep.current;
    const box = scroller.current;
    if (!k || !box) return;
    keep.current = null;
    const el = box.querySelector<HTMLElement>(`.os-plan-col[data-day="${k.day}"]`);
    if (el) box.scrollLeft += el.getBoundingClientRect().left - k.left;
  }, [range.from]);

  // Beim Scrollen: Überschrift nachziehen und rechtzeitig nachladen
  const check = useCallback(() => {
    const box = scroller.current;
    const f = firstVisible();
    if (!box || !f) return;
    setVisible(f.day);
    const r = rangeRef.current;
    const cols = box.querySelectorAll<HTMLElement>(".os-plan-col[data-day]");
    const colW = f.el.getBoundingClientRect().width || 260;
    const shown = Math.ceil(box.clientWidth / colW);
    const idx = Math.round((Date.parse(`${f.day}T12:00:00Z`) - Date.parse(`${r.from}T12:00:00Z`)) / 86400000);
    if (idx + shown + NEAR >= cols.length) void extend("right");
    // Links nur nachladen, wenn „Offen“ klebt: am Handy steht „Offen“ ganz vorn und soll erreichbar bleiben
    const back = box.querySelector<HTMLElement>(".os-plan-col.is-backlog");
    if (idx < NEAR && back && getComputedStyle(back).position === "sticky") void extend("left");
  }, [extend, firstVisible]);
  useEffect(() => {
    check();
  }, [check, range]);
  const ticking = useRef(false);
  const onScroll = () => {
    if (ticking.current) return;
    ticking.current = true;
    requestAnimationFrame(() => {
      ticking.current = false;
      check();
    });
  };

  // Beim Ziehen an den linken oder rechten Rand scrollt der Streifen mit, so weit man will.
  // Läuft über jedes Bild und zusätzlich über dragover (feuert auch bei stillstehender Maus), zeitbasiert.
  const pointerX = useRef<number | null>(null);
  const lastTick = useRef(0);
  const edgeScroll = useCallback(() => {
    const now = performance.now();
    const dt = Math.min(100, now - lastTick.current) / 1000;
    lastTick.current = now;
    const box = scroller.current;
    const x = pointerX.current;
    if (!box || x == null || dt <= 0) return;
    const b = box.getBoundingClientRect();
    const back = box.querySelector<HTMLElement>(".os-plan-col.is-backlog");
    const sticky = back && getComputedStyle(back).position === "sticky";
    const left = sticky ? back.getBoundingClientRect().right : b.left;
    // sanft anlaufen: 25 % Tempo am Beginn der Zone, volles Tempo direkt am Rand
    const push = (depth: number) => Math.ceil(SPEED * dt * (0.25 + 0.75 * Math.min(1, Math.max(0, depth) / EDGE)));
    if (x > b.right - EDGE) box.scrollLeft += push(x - (b.right - EDGE));
    else if (x > left && x < left + EDGE) box.scrollLeft -= push(left + EDGE - x);
  }, []);
  useEffect(() => {
    if (drag == null) return;
    let raf = 0;
    lastTick.current = performance.now();
    const step = () => {
      edgeScroll();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      pointerX.current = null;
    };
  }, [drag, edgeScroll]);

  // In welcher Spalte eine Aufgabe steht: Offenes aus früheren Wochen erscheint heute
  const colOf = (t: PlanTask): string => {
    if (!t.dueDate) return BACKLOG;
    if (!t.done && t.dueDate < anchor) return today;
    return t.dueDate;
  };

  function patch(id: number, next: Partial<PlanTask>) {
    setItems((xs) => xs.map((t) => (t.id === id ? { ...t, ...next } : t)));
  }

  async function run(fn: () => Promise<unknown>, undo: () => void) {
    setError(null);
    try {
      await fn();
    } catch (e) {
      undo();
      setError(e instanceof Error && e.message ? e.message : "Das hat nicht geklappt. Versuch es noch einmal.");
    }
  }

  function moveTo(t: PlanTask, col: string) {
    const dueDate = col === BACKLOG ? null : col;
    if (dueDate === t.dueDate) return;
    patch(t.id, { dueDate });
    void run(() => updateTaskOffline(t, { dueDate }), () => patch(t.id, { dueDate: t.dueDate }));
  }

  // Karte in eine Spalte an eine Stelle legen: Tag setzen (falls anders) und die Reihenfolge der Spalte festschreiben
  function dropAt(t: PlanTask, col: string, index: number) {
    const dueDate = col === BACKLOG ? null : col;
    const rest = items.filter((x) => x.id !== t.id && colOf(x) === col).sort(rank);
    const open = rest.filter((x) => !x.done);
    const order = [...open.slice(0, index), { ...t, dueDate }, ...open.slice(index), ...rest.filter((x) => x.done)];
    const before = items;
    const pos = new Map(order.map((x, i) => [x.id, i + 1]));
    setItems((xs) => xs.map((x) => (pos.has(x.id) ? { ...x, planOrder: pos.get(x.id)!, ...(x.id === t.id ? { dueDate } : {}) } : x)));
    void run(async () => {
      if (dueDate !== t.dueDate) await updateTaskOffline(t, { dueDate });
      await setPlanOrderOffline(order.map((x) => x.id));
    }, () => setItems(before));
  }

  // Index unter den offenen Karten der Spalte, vor dem die gezogene Karte landet (Mitte der Karte als Grenze)
  function slotFor(e: React.DragEvent<HTMLElement>): number {
    const cards = [...e.currentTarget.querySelectorAll<HTMLElement>(".os-plan-card[data-card-id]:not(.is-done)")].filter(
      (el) => Number(el.dataset.cardId) !== drag,
    );
    const i = cards.findIndex((el) => {
      const b = el.getBoundingClientRect();
      return e.clientY < b.top + b.height / 2;
    });
    return i === -1 ? cards.length : i;
  }

  function setPrio(t: PlanTask, priority: number) {
    patch(t.id, { priority });
    void run(() => updateTaskOffline(t, { priority }), () => patch(t.id, { priority: t.priority }));
  }

  function toggleDone(t: PlanTask) {
    patch(t.id, { done: !t.done });
    void run(() => setTaskDoneOffline(t.id, !t.done), () => patch(t.id, { done: t.done }));
  }

  // Änderungen aus dem Schnellmenü (Heute, Morgen, Priorität)
  function patchTask(t: PlanTask, p: TaskPatch) {
    const next: Partial<PlanTask> = {};
    if ("dueDate" in p) next.dueDate = p.dueDate ?? null;
    if (typeof p.priority === "number") next.priority = p.priority;
    patch(t.id, next);
    void run(() => updateTaskOffline(t, p), () => patch(t.id, { dueDate: t.dueDate, priority: t.priority }));
  }

  // In eine Board-Spalte verschieben. Erledigt hakt ab, Claude-Spalten verschwinden aus dem Wochenplan.
  function moveToColumn(t: PlanTask, columnId: number) {
    const role = columns.find((c) => c.id === columnId)?.role ?? null;
    if (role === "done") {
      if (!t.done) toggleDone(t);
      return;
    }
    const before = items;
    if (role && HIDDEN_ROLES.has(role)) setItems((xs) => xs.filter((x) => x.id !== t.id));
    else patch(t.id, { columnId, done: false });
    void run(() => updateTaskOffline(t, { columnId }), () => setItems(before));
  }

  function remove(t: PlanTask) {
    const before = items;
    setItems((xs) => xs.filter((x) => x.id !== t.id));
    void run(() => deleteTasksOffline([t.id]), () => setItems(before));
  }

  async function add(col: string, title: string, pick: TitlePick) {
    const dueDate = col === BACKLOG ? null : col;
    setError(null);
    try {
      const t = await createTaskOffline({ title, dueDate, columnId: inboxColumn, projectId: pick.projectId, areaId: pick.areaId }, inboxColumn);
      // Anzeige wie vom Server: Projekt vor Bereich, Farbe vom Projekt, sonst vom Bereich
      const project = projects.find((x) => x.id === t.projectId) ?? null;
      const area = areas.find((x) => x.id === t.areaId) ?? null;
      setItems((xs) => [...xs, { ...t, projectTitle: project?.title ?? null, areaName: area?.name ?? null, color: project?.color ?? area?.color ?? null, done: false, planOrder: null }]);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Die Aufgabe ließ sich nicht anlegen.");
    }
  }

  // Cmd+D über einer Karte: einen Tag weiter. Liegt der Tag noch nicht im Streifen, sagt ein kurzer Hinweis, wohin.
  useNextDayKey((id) => {
    const t = items.find((x) => x.id === id);
    if (!t || t.done) return;
    const to = nextDay(t.dueDate, today);
    moveTo(t, to);
    setNote(to >= range.from && to <= range.to ? null : `„${t.title}“ liegt jetzt auf ${dayParts(to).long}`);
  });
  useEffect(() => {
    if (!note) return;
    const x = setTimeout(() => setNote(null), 3000);
    return () => clearTimeout(x);
  }, [note]);

  // Pfeile springen eine Woche, „Heute“ zurück zu heute. Fehlt der Tag noch, erst nachladen.
  async function jump(weeks: number) {
    const target = weekStart(addDays(visible, weeks * 7));
    if (target < rangeRef.current.from) await extend("left");
    if (addDays(target, 7) > rangeRef.current.to) await extend("right");
    requestAnimationFrame(() => scrollToDay(target, true));
  }

  const cols = [BACKLOG, ...days];
  const vWeek = weekStart(visible);
  const todayShown = today >= visible && today <= addDays(visible, 3);

  return (
    <section className="os-plan" aria-label="Planen">
      <div className="os-plan-head">
        <span className="os-plan-range">{rangeLabel(span(vWeek, addDays(vWeek, 6)))}</span>
        <div className="os-plan-nav">
          <button type="button" className="os-icon-btn" onClick={() => void jump(-1)} aria-label="Eine Woche zurück"><Chev dir="l" /></button>
          <button type="button" className="os-pill-link" onClick={() => scrollToDay(today, true)} aria-current={todayShown ? "page" : undefined}>Heute</button>
          <button type="button" className="os-icon-btn" onClick={() => void jump(1)} aria-label="Eine Woche weiter"><Chev dir="r" /></button>
        </div>
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      {note && <div className="os-cal-toast" role="status">{note}</div>}

      <div
        className="os-plan-cols"
        ref={scroller}
        onScroll={onScroll}
        onDragOver={(e) => {
          if (drag == null) return;
          pointerX.current = e.clientX;
          edgeScroll();
        }}
      >
        {cols.map((col) => {
          const list = items.filter((t) => colOf(t) === col).sort(rank);
          const isToday = col === today;
          const past = col !== BACKLOG && col < today;
          const d = col === BACKLOG ? null : dayParts(col);
          const open = list.filter((t) => !t.done).length;
          const monday = col !== BACKLOG && weekStart(col) === col;
          let openIdx = 0;
          return (
            <div
              key={col}
              data-day={col === BACKLOG ? undefined : col}
              className={`os-plan-col${isToday ? " is-today" : ""}${past ? " is-past" : ""}${col === BACKLOG ? " is-backlog" : ""}${monday ? " is-monday" : ""}${over === col ? " is-over" : ""}`}
              onDragOver={(e) => {
                if (drag == null) return;
                e.preventDefault();
                setOver(col);
                const i = slotFor(e);
                if (i !== slot) setSlot(i);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setOver(null);
                  setSlot(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const t = items.find((x) => x.id === drag);
                const i = slotFor(e);
                setOver(null);
                setSlot(null);
                setDrag(null);
                if (t) dropAt(t, col, i);
              }}
            >
              <div className="os-plan-col-head">
                {d ? (
                  <span><strong>{d.weekday}</strong> <span className="os-plan-day">{d.day}</span>{monday && <span className="os-plan-kw">KW {isoWeek(col)}</span>}</span>
                ) : (
                  <span><strong>Offen</strong> <span className="os-plan-day">ohne Tag</span></span>
                )}
                {open > 0 && <span className="os-card-meta">{open}</span>}
              </div>
              <AddRow id={`plan-add-${col}`} onAdd={(title, pick) => add(col, title, pick)} label={d ? `Aufgabe für ${d.long}` : "Aufgabe ohne Tag"} projects={projects} areas={areas} />
              <ul className="os-plan-list">
                {list.map((t) => {
                  // Linie vor der k-ten offenen Karte (ohne die gezogene), dort landet sie beim Loslassen
                  const k = t.done || t.id === drag ? -1 : openIdx++;
                  return (
                    <Fragment key={t.id}>
                      {over === col && slot !== null && k === slot && <li className="os-plan-drop" aria-hidden="true" />}
                      <PlanCard
                        t={t}
                        late={!t.done && !!t.dueDate && t.dueDate < today}
                        open={menu === t.id}
                        dragging={drag === t.id}
                        days={span(weekStart(t.dueDate && t.dueDate > today ? t.dueDate : today), addDays(weekStart(t.dueDate && t.dueDate > today ? t.dueDate : today), 6))}
                        today={today}
                        onMenu={() => setMenu(menu === t.id ? null : t.id)}
                        onQuickMenu={(anchor) => {
                          setMenu(null);
                          setQuick({ id: t.id, anchor });
                        }}
                        onDone={() => toggleDone(t)}
                        onMove={(c) => {
                          setMenu(null);
                          moveTo(t, c);
                        }}
                        onPrio={(p) => setPrio(t, p)}
                        onDragStart={() => {
                          setMenu(null);
                          setDrag(t.id);
                        }}
                        onDragEnd={() => {
                          setDrag(null);
                          setOver(null);
                          setSlot(null);
                        }}
                      />
                    </Fragment>
                  );
                })}
                {over === col && slot !== null && slot >= openIdx && <li className="os-plan-drop" aria-hidden="true" />}
              </ul>
            </div>
          );
        })}
      </div>
      {quickTask && (
        <CardQuickMenu
          task={quickTask}
          columns={columns}
          anchor={quick!.anchor}
          today={today}
          onClose={closeQuick}
          onOpen={() => router.push(`/tasks?task=${quickTask.id}`)}
          onToggleDone={() => toggleDone(quickTask)}
          onMoveTo={(id) => moveToColumn(quickTask, id)}
          onPatch={(p) => patchTask(quickTask, p)}
          onDelete={() => remove(quickTask)}
        />
      )}
    </section>
  );
}

// Wie die Spalten im Kanban (Karte 99): „#“ wählt ein Projekt, „/“ einen Bereich. Die Auswahl gilt nur für die eine Aufgabe.
function AddRow({ id, onAdd, label, projects, areas }: { id: string; onAdd: (title: string, pick: TitlePick) => Promise<void>; label: string; projects: ProjectRef[]; areas: Area[] }) {
  const [v, setV] = useState("");
  const [pick, setPick] = useState<TitlePick>({ projectId: null, areaId: null });
  return (
    <form
      className="os-plan-add"
      onSubmit={async (e) => {
        e.preventDefault();
        const title = v.trim();
        if (!title) return;
        setV("");
        setPick({ projectId: null, areaId: null }); // gilt nur für diese Aufgabe (23.11.2026)
        await onAdd(title, pick);
      }}
    >
      <TitleInput
        id={id}
        className="os-plan-add-input"
        value={v}
        onValueChange={setV}
        projects={projects}
        areas={areas}
        projectId={pick.projectId}
        areaId={pick.areaId}
        showPicked
        onPick={(x) => setPick((cur) => ({ ...cur, ...x }))}
        placeholder="Aufgabe, # Projekt, / Bereich"
        aria-label={label}
        maxLength={300}
        autoComplete="off"
        autoCapitalize="sentences"
        enterKeyHint="done"
      />
    </form>
  );
}

type CardProps = {
  t: PlanTask;
  late: boolean;
  open: boolean;
  dragging: boolean;
  days: string[];
  today: string;
  onMenu: () => void;
  onQuickMenu: (anchor: CardAnchor) => void;
  onDone: () => void;
  onMove: (col: string) => void;
  onPrio: (p: number) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
};

const HOLD_MS = 450;

function PlanCard({ t, late, open, dragging, days, today, onMenu, onQuickMenu, onDone, onMove, onPrio, onDragStart, onDragEnd }: CardProps) {
  // Wie TaskCard im Kanban: lange drücken (Handy) oder Rechtsklick öffnet das Schnellmenü, der Tipp danach zählt nicht
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const fired = useRef(false);
  const cancelHold = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };
  const openQuick = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    onQuickMenu({ top: r.top, bottom: r.bottom, left: r.left, width: r.width });
  };
  const touch = useSyncExternalStore(noop, () => window.matchMedia("(pointer: coarse)").matches, () => false);
  const color = t.color;
  // Läuft der Timer dieser Aufgabe, zeigt die Karte ihn wie in Quest (23.11.2026)
  const router = useRouter();
  const timer = useTimer(`t${t.id}`, t.focusSeconds, t.focusSince);
  const live = timer.running && !t.done;
  return (
    <li
      className={`os-plan-card${t.done ? " is-done" : ""}${open ? " is-open" : ""}${live ? " is-running" : ""}${dragging ? " is-dragging" : ""}`}
      data-card-id={t.id}
      data-color={colorKey(color) ?? "grau"}
      style={colorStyle(color)}
      data-timer-task={t.done ? undefined : t.id}
      draggable={!touch && !t.done}
      onPointerDown={(e) => {
        fired.current = false;
        if (e.pointerType !== "touch" || (e.target as HTMLElement).closest(".os-plan-card-foot button, .os-plan-live, .os-plan-menu")) return;
        const el = e.currentTarget;
        cancelHold();
        hold.current = {
          x: e.clientX,
          y: e.clientY,
          timer: setTimeout(() => {
            hold.current = null;
            fired.current = true;
            navigator.vibrate?.(10);
            window.getSelection()?.removeAllRanges();
            openQuick(el);
          }, HOLD_MS),
        };
      }}
      onPointerMove={(e) => {
        if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 8) cancelHold();
      }}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest(".os-plan-menu")) return;
        e.preventDefault();
        if (!fired.current) openQuick(e.currentTarget);
      }}
      onDragStart={(e) => {
        cancelHold();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(t.id));
        onDragStart();
      }}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        className="os-plan-card-body"
        onClick={() => {
          if (fired.current) {
            fired.current = false;
            return;
          }
          onMenu();
        }}
        aria-expanded={open}
      >
        <span className="os-plan-card-title">{t.title}</span>
      </button>
      <div className="os-plan-card-foot">
        <button type="button" className={`os-plan-check${t.done ? " is-on" : ""}`} onClick={onDone} aria-label={t.done ? `Wieder öffnen: ${t.title}` : `Erledigt: ${t.title}`}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7" /></svg>
        </button>
        {(t.projectTitle || t.areaName) && (
          <span className="os-plan-chip"><span className="os-dot-c" />{t.projectTitle ?? t.areaName}</span>
        )}
        {late && <span className="os-plan-late">überfällig</span>}
        <span className="grow" />
        {!live && timer.seconds >= 60 && <span className="os-card-meta os-plan-time">{clock(timer.seconds)}</span>}
        {t.priority > 0 && (
          <span className="os-prio" data-p={t.priority} aria-label={`Priorität ${t.priority} von 3`}>
            {[1, 2, 3].map((i) => <span key={i} className={i <= t.priority ? "on" : ""} />)}
          </span>
        )}
      </div>
      {live && (
        <div className="os-plan-live">
          <span className="os-focus-live" aria-hidden="true" />
          <span className="os-plan-live-time">{clock(timer.seconds)}</span>
          <button
            type="button"
            className="os-plan-live-btn"
            aria-label={`Timer pausieren: ${t.title}`}
            title="Pausieren (Leertaste)"
            onClick={() => void toggleTimer(t.id, () => router.refresh())}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M9 5v14M15 5v14" /></svg>
          </button>
        </div>
      )}
      {open && (
        <div className="os-plan-menu">
          <div className="os-plan-menu-row" role="group" aria-label="Auf Tag legen">
            {days.map((d) => (
              <button key={d} type="button" className={`os-plan-pick${t.dueDate === d ? " is-on" : ""}${d === today ? " is-today" : ""}`} onClick={() => onMove(d)}>
                {dayParts(d).weekday}
              </button>
            ))}
            <button type="button" className={`os-plan-pick${!t.dueDate ? " is-on" : ""}`} onClick={() => onMove(BACKLOG)}>Offen</button>
          </div>
          <div className="os-plan-menu-row" role="group" aria-label="Priorität">
            {[0, 1, 2, 3].map((p) => (
              <button key={p} type="button" className={`os-plan-pick${t.priority === p ? " is-on" : ""}`} onClick={() => onPrio(p)}>
                {p === 0 ? "Keine" : ["", "Niedrig", "Mittel", "Hoch"][p]}
              </button>
            ))}
          </div>
          <div className="os-plan-menu-row">
            {!t.done && (
              <Link className="os-next-btn os-plan-go" href={`/fokus?task=${t.id}`}>
                <Play /> Fokus
              </Link>
            )}
            <Link className="os-next-btn" href={`/tasks?task=${t.id}`}>Öffnen</Link>
          </div>
        </div>
      )}
    </li>
  );
}
