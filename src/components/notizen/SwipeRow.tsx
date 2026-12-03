"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// Wischen nach links wie in Apple Notizen: kurz wischen zeigt „Löschen“, ganz durchwischen löscht sofort.
// Geht am Touchscreen, mit gedrückter Maus und mit zwei Fingern auf dem Trackpad.
// Vertikales Scrollen bleibt beim Browser (touch-action: pan-y).
const ACTION = 88;

export function SwipeRow({ open, onOpen, onDelete, children }: { open: boolean; onOpen: (open: boolean) => void; onDelete: () => void; children: ReactNode }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number; base: number; dir: "h" | "v" | null } | null>(null);
  const moved = useRef(false);
  const dragRef = useRef<number | null>(null);
  const [drag, setDragState] = useState<number | null>(null);
  const [gone, setGone] = useState<number | null>(null);

  // Aktuelle Werte für die nativen Listener (Trackpad), ohne sie neu zu binden
  const live = useRef({ open, onOpen, onDelete });
  useEffect(() => {
    live.current = { open, onOpen, onDelete };
  });

  const offset = gone ?? drag ?? (open ? -ACTION : 0);

  function setDrag(v: number | null) {
    dragRef.current = v;
    setDragState(v);
  }

  function width() {
    return rowRef.current?.offsetWidth ?? 400;
  }

  function remove() {
    setGone(-width());
    setDrag(null);
    setTimeout(() => live.current.onDelete(), 180);
  }

  function move(s: { x: number; y: number; base: number; dir: "h" | "v" | null }, x: number, y: number) {
    const dx = x - s.x;
    const dy = y - s.y;
    if (!s.dir) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return false;
      s.dir = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
    }
    if (s.dir !== "h") return false;
    moved.current = true;
    setDrag(Math.min(0, Math.max(-width(), s.base + dx)));
    return true;
  }

  function finish() {
    const d = dragRef.current;
    if (d === null) return;
    if (d < -width() * 0.6) return remove();
    setDrag(null);
    live.current.onOpen(d < -ACTION / 2);
  }

  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });

  // Trackpad: zwei Finger seitlich wischen kommt als wheel mit deltaX. Nicht passiv, damit der Browser nicht „Zurück“ macht.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    let sum = 0;
    let base = 0;
    let active = false;
    let quietUntil = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function onWheel(e: WheelEvent) {
      if (!active && Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      if (Date.now() < quietUntil) return; // Nachschwung nach dem Loslassen ignorieren
      if (!active) {
        active = true;
        sum = 0;
        base = live.current.open ? -ACTION : 0;
      }
      sum += e.deltaX;
      const w = rowRef.current?.offsetWidth ?? 400;
      const d = Math.min(0, Math.max(-w, base - sum));
      dragRef.current = d;
      setDragState(d);
      moved.current = d !== base;
      clearTimeout(timer);
      timer = setTimeout(() => {
        active = false;
        quietUntil = Date.now() + 350;
        finishRef.current();
        setTimeout(() => (moved.current = false), 50);
      }, 140);
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      clearTimeout(timer);
    };
  }, []);

  return (
    <div className="os-swipe" ref={rowRef}>
      <button
        type="button"
        className="os-swipe-del"
        tabIndex={open ? 0 : -1}
        aria-hidden={!open}
        style={{ width: Math.max(ACTION, -offset), visibility: offset < 0 ? "visible" : "hidden" }}
        onClick={remove}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
        <span>Löschen</span>
      </button>
      <div
        ref={bodyRef}
        className="os-swipe-body"
        style={{ transform: `translateX(${offset}px)`, transition: drag === null ? "transform 0.22s ease" : "none" }}
        onDragStart={(e) => e.preventDefault()}
        onTouchStart={(e) => {
          const t = e.touches[0];
          start.current = { x: t.clientX, y: t.clientY, base: open ? -ACTION : 0, dir: null };
          moved.current = false;
        }}
        onTouchMove={(e) => {
          const s = start.current;
          if (!s) return;
          const t = e.touches[0];
          move(s, t.clientX, t.clientY);
        }}
        onTouchEnd={() => {
          const s = start.current;
          start.current = null;
          if (!s || s.dir !== "h") return;
          finish();
        }}
        onPointerDown={(e) => {
          // Maus am Desktop: gedrückt halten und nach links ziehen
          if (e.pointerType !== "mouse" || e.button !== 0) return;
          start.current = { x: e.clientX, y: e.clientY, base: open ? -ACTION : 0, dir: null };
          moved.current = false;
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (e.pointerType !== "mouse" || !s) return;
          if (move(s, e.clientX, e.clientY)) {
            e.preventDefault();
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
            window.getSelection()?.removeAllRanges();
          }
        }}
        onPointerUp={(e) => {
          if (e.pointerType !== "mouse") return;
          const s = start.current;
          start.current = null;
          if (!s || s.dir !== "h") return;
          finish();
        }}
        onPointerCancel={(e) => {
          if (e.pointerType !== "mouse") return;
          start.current = null;
          if (dragRef.current !== null) finish();
        }}
        onClickCapture={(e) => {
          // Nach dem Wischen oder bei offener Zeile: Klicken schließt nur, statt die Notiz zu öffnen
          if (moved.current || open) {
            e.preventDefault();
            e.stopPropagation();
            moved.current = false;
            if (open) onOpen(false);
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
