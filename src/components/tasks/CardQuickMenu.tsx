"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TaskPatch } from "@/app/(app)/actions";
import { colorKey, colorStyle } from "@/lib/farben";
import { PRIORITY_LABEL, type Column, type Task } from "@/lib/types";

export type CardAnchor = { top: number; bottom: number; left: number; width: number };

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Schnellmenü an der Karte (Karte 99): am Handy lange drücken, am Mac Rechtsklick.
// Sitzt direkt unter der Karte, sonst darüber, und bleibt immer ganz im Bild.
export function CardQuickMenu({
  task,
  columns,
  anchor,
  today,
  onClose,
  onOpen,
  onToggleDone,
  onMoveTo,
  onPatch,
  onDelete,
}: {
  task: Task;
  columns: Column[];
  anchor: CardAnchor;
  today: string;
  onClose: () => void;
  onOpen: () => void;
  onToggleDone: () => void;
  onMoveTo: (columnId: number) => void;
  onPatch: (patch: TaskPatch) => void;
  onDelete: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  const isDone = columns.find((c) => c.id === task.columnId)?.role === "done";
  const tomorrow = addDays(today, 1);

  // Lage erst nach dem Messen setzen (direkt am Element, damit nichts springt)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const gap = 8;
    // nicht unter die Leiste oben (Handy) und nicht in die Notch
    const top0 = Math.max(12, (document.querySelector(".os-mbar")?.getBoundingClientRect().bottom ?? 0) + 4);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let top = anchor.bottom + gap;
    if (top + h > vh - 12) top = anchor.top - gap - h; // passt nicht drunter: darüber
    top = Math.min(Math.max(top, top0), Math.max(top0, vh - 12 - h)); // zur Not mittig ins Bild
    const left = Math.min(Math.max(12, anchor.left + anchor.width / 2 - w / 2), vw - 12 - w);
    el.style.top = `${Math.round(top)}px`;
    el.style.left = `${Math.round(left)}px`;
    el.style.visibility = "visible";
    el.focus({ preventScroll: true });
  }, [anchor]);

  useEffect(() => {
    document.documentElement.classList.add("os-lock");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("os-lock");
    };
  }, [onClose]);

  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };

  return (
    <>
      <div
        className="os-qm-veil"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div ref={ref} className="os-qm" role="menu" aria-label={`Schnellmenü für „${task.title}“`} tabIndex={-1} style={{ visibility: "hidden" }}>
        <div className="os-qm-title">{task.title}</div>
        <div className="os-qm-grid">
          <button type="button" role="menuitem" onClick={act(onOpen)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
            Öffnen
          </button>
          <button type="button" role="menuitem" onClick={act(onToggleDone)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7" /></svg>
            {isDone ? "Wieder öffnen" : "Erledigt"}
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={task.dueDate === today} onClick={act(() => onPatch({ dueDate: task.dueDate === today ? null : today }))}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></svg>
            Heute
          </button>
          <button type="button" role="menuitemcheckbox" aria-checked={task.dueDate === tomorrow} onClick={act(() => onPatch({ dueDate: task.dueDate === tomorrow ? null : tomorrow }))}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></svg>
            Morgen
          </button>
        </div>

        <span className="os-qm-label">Priorität</span>
        <div className="os-qm-chips">
          {PRIORITY_LABEL.map((l, i) => (
            <button key={l} type="button" role="menuitemradio" aria-checked={task.priority === i} className="os-qa-chip" onClick={act(() => onPatch({ priority: i }))}>{l}</button>
          ))}
        </div>

        <span className="os-qm-label">Verschieben nach</span>
        <div className="os-qm-chips">
          {columns
            .filter((c) => c.id !== task.columnId)
            .map((c) => (
              <button key={c.id} type="button" role="menuitem" className="os-qa-chip" onClick={act(() => onMoveTo(c.id))}>
                <span className="os-col-dot" data-color={colorKey(c.color)} style={colorStyle(c.color)} />
                {c.name}
              </button>
            ))}
        </div>

        <button type="button" role="menuitem" className={`os-qm-delete${confirm ? " is-confirm" : ""}`} onClick={confirm ? act(onDelete) : () => setConfirm(true)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
          {confirm ? "Nochmal tippen zum Löschen" : "Löschen"}
        </button>
      </div>
    </>
  );
}
