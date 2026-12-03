"use client";

import { useRef } from "react";
import { formatDue, isOverdue } from "@/lib/format";
import type { Column, Task } from "@/lib/types";
import { Avatar } from "../Avatar";
import { colorKey, colorStyle } from "@/lib/farben";
import { TaskTimeBadge } from "../fokus/timer";
import type { CardAnchor } from "./CardQuickMenu";

type Props = {
  task: Task;
  column: Column;
  areaName?: string;
  areaColor?: string | null;
  projectTitle?: string;
  projectColor?: string | null;
  today: string;
  dragging: boolean;
  dropBefore: boolean; // Linie über der Karte: hier landet die gezogene Karte
  dropAfter?: boolean; // Linie unter der Karte (Ende der Spalte)
  onOpen: () => void;
  onToggleDone: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onQuickMenu?: (anchor: CardAnchor) => void; // lange drücken (Handy) oder Rechtsklick
  draggable?: boolean;
};

const HOLD_MS = 450;

export function TaskCard(p: Props) {
  const { task, column } = p;
  const done = task.checklist.filter((i) => i.done).length;
  const isDone = column.role === "done";
  const late = !isDone && isOverdue(task.dueDate, p.today);
  // Lange drücken: nach 450 ms ohne Bewegung öffnet das Schnellmenü, der folgende Klick öffnet die Karte dann nicht
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const fired = useRef(false);
  const cancelHold = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };
  const openQuick = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    p.onQuickMenu?.({ top: r.top, bottom: r.bottom, left: r.left, width: r.width });
  };
  return (
    <div
      className={`os-card-task${p.dragging ? " is-dragging" : ""}${p.dropBefore ? " is-drop-before" : ""}${p.dropAfter ? " is-drop-after" : ""}`}
      data-role={column.role ?? undefined}
      data-card-id={task.id}
      data-timer-task={column.role !== "done" ? task.id : undefined}
      draggable={p.draggable ?? true}
      onDragStart={(e) => {
        cancelHold();
        p.onDragStart(e);
      }}
      onDragEnd={p.onDragEnd}
      onPointerDown={(e) => {
        fired.current = false;
        if (e.pointerType !== "touch" || !p.onQuickMenu || (e.target as HTMLElement).closest("button, a")) return;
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
        if (!p.onQuickMenu) return;
        e.preventDefault();
        if (!fired.current) openQuick(e.currentTarget);
      }}
      onClick={() => {
        if (fired.current) {
          fired.current = false;
          return;
        }
        p.onOpen();
      }}
      onKeyDown={(e) => {
        // Leertaste startet oder pausiert den Timer (siehe TimerRoot), Enter öffnet
        if (e.key === "Enter") {
          e.preventDefault();
          p.onOpen();
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`${task.title} öffnen`}
    >
      <div className="os-card-task-head">
        {/* Abhaken direkt auf der Karte; bei erledigten Karten holt der Haken sie zurück nach „Heute“ */}
        <button
          type="button"
          role="checkbox"
          aria-checked={isDone}
          className="os-card-check"
          aria-label={isDone ? `„${task.title}“ wieder öffnen` : `„${task.title}“ abhaken`}
          title={isDone ? "Wieder öffnen" : "Abhaken"}
          draggable={false}
          onClick={(e) => {
            e.stopPropagation();
            p.onToggleDone();
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7" /></svg>
        </button>
        <div className="os-card-task-title">{task.title}</div>
      </div>
      {task.stand && column.role !== "done" && <div className="os-card-task-stand">{task.stand}</div>}
      {(p.areaName || p.projectTitle || task.dueDate || task.checklist.length > 0 || task.source === "mail") && (
        <div className="os-card-task-meta">
          {task.source === "mail" && <span className="os-tag" data-color="meer" title="Aus dem Postfach">E-Mail</span>}
          {p.areaName && <span className="os-tag" data-color={colorKey(p.areaColor)} style={colorStyle(p.areaColor)}>{p.areaName}</span>}
          {p.projectTitle && <span className="os-tag" data-color={colorKey(p.projectColor)} style={colorStyle(p.projectColor)}>{p.projectTitle}</span>}
          {task.dueDate && <span className={`os-tag${late ? " is-late" : ""}`}>{late ? "Überfällig · " : ""}{formatDue(task.dueDate, p.today)}</span>}
          {task.checklist.length > 0 && <span className="os-tag">{done}/{task.checklist.length}</span>}
        </div>
      )}
      <div className="os-card-task-foot">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Avatar owner={task.owner} />
          {task.priority > 0 && (
            <span className="os-prio" data-p={task.priority} aria-label={`Priorität ${task.priority} von 3`}>
              {[1, 2, 3].map((i) => <span key={i} className={i <= task.priority ? "on" : ""} />)}
            </span>
          )}
        </span>
        <span className="os-card-task-actions">
          {column.role !== "done" && <TaskTimeBadge taskId={task.id} base={task.focusSeconds} startedAt={task.focusSince} />}
          {task.sessionUrl && (
            <a
              className="os-next-btn"
              href={task.sessionUrl}
              onClick={(e) => e.stopPropagation()}
              aria-label="Claude-Session öffnen"
              title="In der Claude-App öffnen"
            >
              <span className="os-next-label">Session</span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>
            </a>
          )}
        </span>
      </div>
    </div>
  );
}
