"use client";

import Link from "next/link";
import { useState } from "react";
import { setTaskDone } from "@/app/(app)/actions";
import { formatDue, isOverdue } from "@/lib/format";
import type { Task } from "@/lib/types";

// Prio-Tasks für heute: abhaken direkt auf der Startseite
export function TodayTasks({ tasks, today }: { tasks: Task[]; today: string }) {
  const [done, setDone] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  if (tasks.length === 0) {
    return (
      <div className="os-empty">
        <strong>Für heute ist nichts geplant</strong>
        <span>
          Zieh Tasks im <Link href="/tasks?ansicht=kanban">Board</Link> in die Spalte „Heute“ oder gib ihnen ein Fälligkeitsdatum.
        </span>
      </div>
    );
  }

  return (
    <>
      <ul className="os-list">
        {tasks.map((t) => {
          const isDone = done.has(t.id);
          const late = isOverdue(t.dueDate, today);
          return (
            <li key={t.id}>
              <div className={`os-list-item${isDone ? " is-done" : ""}`}>
                <input
                  type="checkbox"
                  style={{ width: 18, height: 18, accentColor: "var(--ink)" }}
                  checked={isDone}
                  aria-label={`Erledigt: ${t.title}`}
                  onChange={async () => {
                    const next = new Set(done);
                    if (isDone) next.delete(t.id);
                    else next.add(t.id);
                    setDone(next);
                    try {
                      await setTaskDone(t.id, !isDone);
                    } catch {
                      setDone(done);
                      setError("Das hat nicht geklappt. Versuch es noch einmal.");
                    }
                  }}
                />
                <Link href={`/tasks?task=${t.id}`} className="grow" style={{ textDecoration: "none", padding: "12px 0" }}>{t.title}</Link>
                {t.priority > 0 && (
                  <span className="os-prio" data-p={t.priority} aria-label={`Priorität ${t.priority} von 3`}>
                    {[1, 2, 3].map((i) => <span key={i} className={i <= t.priority ? "on" : ""} />)}
                  </span>
                )}
                {t.dueDate && <span className={`os-tag${late ? " is-late" : ""}`}>{late ? "Überfällig" : formatDue(t.dueDate, today)}</span>}
              </div>
            </li>
          );
        })}
      </ul>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </>
  );
}
