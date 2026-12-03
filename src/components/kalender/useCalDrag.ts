"use client";

// Termine ziehen wie im Google Kalender: im Raster auf eine andere Uhrzeit oder einen anderen Tag,
// unten an der Kante länger oder kürzer, ganztägige Balken seitlich, im Monat auf einen anderen Tag.
// Maus: ziehen ab ein paar Pixeln Weg. Finger: kurz gedrückt halten, dann ziehen (sonst scrollt die Seite normal).
import { useEffect, useRef, useState } from "react";
import { addDays } from "@/lib/format";
import type { CalEvent } from "@/lib/types";
import { fromZoned } from "@/lib/zeit";

export type DragKind = "time" | "resize" | "bar" | "month";
export type MoveChange = { allDay: boolean; start: string; end: string };
export type DragPreview = {
  key: string;
  ev: CalEvent;
  kind: DragKind;
  from: number; // Spalte oder Zelle, an der gegriffen wurde
  day: number; // Ziel-Spalte oder -Zelle
  startMin: number;
  endMin: number;
  delta: number; // Balken: Verschiebung in Tagen
  saving: boolean;
};
export type Seg = { day: number; startMin: number; endMin: number };

type Grab = Seg & {
  kind: DragKind;
  ev: CalEvent;
  touch: boolean;
  pointerId: number;
  x0: number;
  y0: number;
  x: number;
  y: number;
  grabMin: number; // wo im Termin gegriffen wurde, in Minuten ab Beginn
  active: boolean;
  timer: number | null;
  preview: DragPreview;
  stop: () => void;
};

const SNAP = 15; // Minuten-Raster beim Ziehen
const LONG_PRESS = 380; // ms gedrückt halten am Handy

export const evKey = (ev: CalEvent) => `${ev.calendarId}-${ev.id}`;

type Opts = {
  days: string[];
  px: number; // Pixel pro Minute im Raster
  body: React.RefObject<HTMLElement | null>; // enthält die Tagesspalten [data-col]
  month: React.RefObject<HTMLElement | null>; // enthält die Monatszellen [data-cell]
  scroller: React.RefObject<HTMLElement | null>;
  onDrop: (ev: CalEvent, change: MoveChange) => void;
};

const rects = (root: HTMLElement | null, sel: string) =>
  root ? [...root.querySelectorAll<HTMLElement>(sel)].map((el) => el.getBoundingClientRect()) : [];

function colAt(cols: DOMRect[], x: number): number {
  if (!cols.length) return -1;
  for (let i = 0; i < cols.length; i++) if (x < cols[i].right) return i;
  return cols.length - 1;
}

const same = (a: DragPreview, b: DragPreview) => a.day === b.day && a.startMin === b.startMin && a.endMin === b.endMin && a.delta === b.delta;

export function useCalDrag(opts: Opts) {
  const [preview, setPreview] = useState<DragPreview | null>(null);
  const grab = useRef<Grab | null>(null);
  const o = useRef(opts);
  const quietUntil = useRef(0); // bis dahin keine Klicks und kein Wischen (direkt nach dem Loslassen)

  useEffect(() => {
    o.current = opts;
  });

  // Während des Ziehens am Handy nicht scrollen und kein Kontextmenü
  useEffect(() => {
    const block = (e: Event) => {
      if (grab.current?.active) e.preventDefault();
    };
    document.addEventListener("touchmove", block, { passive: false });
    document.addEventListener("contextmenu", block);
    return () => {
      document.removeEventListener("touchmove", block);
      document.removeEventListener("contextmenu", block);
      grab.current?.stop();
    };
  }, []);

  function compute(g: Grab): DragPreview {
    const { px, body, month } = o.current;
    if (g.kind === "month") {
      const cells = rects(month.current, "[data-cell]");
      const i = cells.findIndex((r) => g.x >= r.left && g.x < r.right && g.y >= r.top && g.y < r.bottom);
      return { ...g.preview, day: i >= 0 ? i : g.preview.day };
    }
    const cols = rects(body.current, "[data-col]");
    const i = colAt(cols, g.x);
    if (i < 0) return g.preview;
    if (g.kind === "bar") return { ...g.preview, delta: i - g.day };
    // Kleine Bewegung am selben Tag: Zeit bleibt, damit 10:10 nicht ungewollt zu 10:15 wird
    const still = Math.abs(g.y - g.y0) < (SNAP * px) / 2;
    if (g.kind === "resize") {
      if (still) return { ...g.preview, endMin: g.endMin };
      const at = (g.y - cols[g.day].top) / px;
      return { ...g.preview, endMin: Math.min(1440, Math.max(g.startMin + SNAP, Math.round(at / SNAP) * SNAP)) };
    }
    if (still && i === g.day) return { ...g.preview, day: i, startMin: g.startMin, endMin: g.endMin };
    const dur = g.endMin - g.startMin;
    const at = (g.y - cols[i].top) / px - g.grabMin;
    const start = Math.min(Math.max(0, 1440 - dur), Math.max(0, Math.round(at / SNAP) * SNAP));
    return { ...g.preview, day: i, startMin: start, endMin: start + dur };
  }

  function update(g: Grab) {
    const p = compute(g);
    if (same(p, g.preview)) return;
    g.preview = p;
    setPreview(p);
  }

  // Neue Zeiten aus der Vorschau. null: nichts geändert
  function changeOf(g: Grab, p: DragPreview): MoveChange | null {
    const { days } = o.current;
    const ev = g.ev;
    const ms = (iso: string) => new Date(iso).getTime();
    const iso = (t: number) => new Date(t).toISOString();
    const shift = (a: number, b: number) => fromZoned(days[b]).getTime() - fromZoned(days[a]).getTime();
    if (g.kind === "time") {
      if (p.day === g.day && p.startMin === g.startMin) return null;
      const s = shift(g.day, p.day) + (p.startMin - g.startMin) * 60_000;
      return { allDay: false, start: iso(ms(ev.start) + s), end: iso(ms(ev.end) + s) };
    }
    if (g.kind === "resize") {
      if (p.endMin === g.endMin) return null;
      return { allDay: false, start: iso(ms(ev.start)), end: iso(ms(ev.end) + (p.endMin - g.endMin) * 60_000) };
    }
    const d = g.kind === "bar" ? p.delta : p.day - g.day;
    if (!d) return null;
    if (ev.allDay) return { allDay: true, start: addDays(ev.start, d), end: addDays(ev.end, d) };
    const s = shift(g.day, g.day + d);
    return { allDay: false, start: iso(ms(ev.start) + s), end: iso(ms(ev.end) + s) };
  }

  function activate(g: Grab) {
    g.active = true;
    g.timer = null;
    g.preview = compute(g);
    setPreview(g.preview);
    document.documentElement.classList.add(g.kind === "resize" ? "os-cal-resizing" : "os-cal-dragging");
    if (g.touch) navigator.vibrate?.(8);
    // Am Rand des Rasters weiterscrollen
    const tick = () => {
      if (grab.current !== g || !g.active) return;
      const sc = o.current.scroller.current;
      if (sc && (g.kind === "time" || g.kind === "resize") && sc.scrollHeight > sc.clientHeight) {
        const r = sc.getBoundingClientRect();
        const edge = 44;
        const dy = g.y < r.top + edge ? -(r.top + edge - g.y) / 3 : g.y > r.bottom - edge ? (g.y - (r.bottom - edge)) / 3 : 0;
        if (dy) {
          sc.scrollTop += Math.max(-18, Math.min(18, dy));
          update(g);
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // Auf pointerdown eines Termins: greifen. seg: Spalte und Minuten des angefassten Stücks
  function start(e: React.PointerEvent<HTMLElement>, kind: DragKind, ev: CalEvent, seg?: Seg) {
    if (!ev.movable || grab.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.pointerType === "mouse") e.preventDefault(); // keine Textauswahl beim Ziehen
    const touch = e.pointerType !== "mouse";
    let day = seg?.day ?? 0;
    if (kind === "bar") day = Math.max(0, colAt(rects(o.current.body.current, "[data-col]"), e.clientX));
    const startMin = seg?.startMin ?? 0;
    const endMin = seg?.endMin ?? 0;
    const top = e.currentTarget.getBoundingClientRect().top;
    const g: Grab = {
      kind,
      ev,
      touch,
      pointerId: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      x: e.clientX,
      y: e.clientY,
      day,
      startMin,
      endMin,
      grabMin: kind === "time" ? (e.clientY - top) / o.current.px : 0,
      active: false,
      timer: null,
      preview: { key: evKey(ev), ev, kind, from: day, day, startMin, endMin, delta: 0, saving: false },
      stop: () => {},
    };

    const onMove = (pe: PointerEvent) => {
      if (pe.pointerId !== g.pointerId) return;
      g.x = pe.clientX;
      g.y = pe.clientY;
      if (!g.active) {
        const dist = Math.hypot(g.x - g.x0, g.y - g.y0);
        if (touch) {
          if (dist > 8) stop(); // Finger bewegt sich vor dem Halten: das ist Scrollen
          return;
        }
        if (dist < 4) return;
        activate(g);
      }
      update(g);
    };
    const onUp = (pe: PointerEvent) => {
      if (pe.pointerId !== g.pointerId) return;
      stop();
      if (!g.active) return;
      quietUntil.current = Date.now() + 400;
      const change = changeOf(g, g.preview);
      if (!change) {
        setPreview(null);
        return;
      }
      setPreview({ ...g.preview, saving: true });
      o.current.onDrop(g.ev, change);
    };
    const onCancel = (pe: PointerEvent) => {
      if (pe.pointerId !== g.pointerId) return;
      const was = g.active;
      stop();
      if (was) setPreview(null);
    };
    const onKey = (ke: KeyboardEvent) => {
      if (ke.key !== "Escape") return;
      const was = g.active;
      stop();
      if (was) {
        quietUntil.current = Date.now() + 400;
        setPreview(null);
      }
    };
    function stop() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      if (g.timer) window.clearTimeout(g.timer);
      document.documentElement.classList.remove("os-cal-dragging", "os-cal-resizing");
      if (grab.current === g) grab.current = null;
    }
    g.stop = stop;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
    if (touch) g.timer = window.setTimeout(() => activate(g), LONG_PRESS);
    grab.current = g;
  }

  return {
    preview,
    start,
    // Im onClick eines Termins: false direkt nach dem Ziehen, damit sich kein Fenster öffnet
    clickOk: () => Date.now() > quietUntil.current,
    // Wischen zum Blättern aussetzen, solange gezogen wird
    busy: () => !!grab.current?.active || Date.now() < quietUntil.current,
    clear: () => setPreview(null),
  };
}
