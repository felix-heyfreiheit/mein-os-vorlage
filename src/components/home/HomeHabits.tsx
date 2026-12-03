"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { colorKey, colorStyle } from "@/lib/farben";
import { shownDays, streak, type Habit } from "@/lib/habits-shared";
import { habitOffline } from "@/lib/offline/actions";
import { usePendingKey } from "@/lib/offline/overlays";
import { pending } from "@/lib/offline/queue";
import { ArrowIcon } from "./HomeFocus";

// Habits auf der Startseite (20.11.2026, Stil Route 1): längste laufende Serie groß, darunter ein Punkteraster
// mit den letzten sieben Tagen je Habit. Der Punkt für heute hakt ab.
const wd = new Intl.DateTimeFormat("de-DE", { weekday: "narrow", timeZone: "UTC" });

export function HomeHabits({ habits: fromServer, today }: { habits: Habit[]; today: string }) {
  const days = useMemo(() => shownDays(today, 7), [today]);
  const [local, setLocal] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const queueKey = usePendingKey();
  const [seen, setSeen] = useState(fromServer);
  if (seen !== fromServer) {
    setSeen(fromServer);
    setLocal({});
  }

  const habits = useMemo(() => {
    const over: Record<string, boolean> = {};
    if (queueKey) for (const e of pending()) if (e.kind === "toggleHabit") over[`${e.habitId}|${e.day}`] = e.done;
    Object.assign(over, local);
    return fromServer.map((h) => {
      const set = new Set(h.checks);
      for (const [key, done] of Object.entries(over)) {
        const [id, day] = key.split("|");
        if (Number(id) !== h.id) continue;
        if (done) set.add(day);
        else set.delete(day);
      }
      return { ...h, checks: [...set] };
    });
  }, [fromServer, local, queueKey]);

  function toggle(h: Habit) {
    const done = !h.checks.includes(today);
    const key = `${h.id}|${today}`;
    setLocal((l) => ({ ...l, [key]: done }));
    setError(null);
    habitOffline.toggle(h.id, today, done).then(
      (r) => {
        if (!r.ok) {
          setError(r.error);
          setLocal((l) => ({ ...l, [key]: !done }));
        }
      },
      () => {
        setError("Nicht gespeichert");
        setLocal((l) => ({ ...l, [key]: !done }));
      },
    );
  }

  const best = habits.reduce((m, h) => Math.max(m, streak(h.checks, today)), 0);
  const doneToday = habits.filter((h) => h.checks.includes(today)).length;

  return (
    <section className="hm-t hm-habits" aria-labelledby="hm-habits-title">
      <div className="hm-th">
        <h2 id="hm-habits-title" className="hm-chip"><i />Habits</h2>
        <span className="hm-grow" />
        <Link href="/habits" className="hm-arrow" aria-label="Habits öffnen"><ArrowIcon /></Link>
      </div>
      {habits.length === 0 ? (
        <p className="hm-meta">Noch keine Habits. <Link href="/habits">Erstes anlegen</Link></p>
      ) : (
        <>
          <div className="hm-habit-big">
            <b>{best}</b>
            <span>{best === 1 ? "Tag" : "Tage"} in Serie<br />heute {doneToday} von {habits.length}</span>
          </div>
          {error && <p className="hm-meta" role="alert">{error}</p>}
          <div className="hm-dots" role="list">
            <span className="hm-dots-name" aria-hidden="true" />
            {days.map((d) => <span key={d} className="hm-dots-wd" aria-hidden="true">{wd.format(new Date(`${d}T00:00:00Z`))}</span>)}
            {habits.map((h) => {
              const set = new Set(h.checks);
              return (
                <div key={h.id} role="listitem" className="hm-dots-row" data-color={colorKey(h.color) ?? "meer"} style={colorStyle(h.color)}>
                  <span className="hm-dots-name">{h.title}</span>
                  {days.map((d) =>
                    d === today ? (
                      <button
                        key={d}
                        type="button"
                        className={`hm-dot is-today${set.has(d) ? " is-on" : ""}`}
                        aria-pressed={set.has(d)}
                        aria-label={set.has(d) ? `${h.title}: heute erledigt, zurücknehmen` : `${h.title}: heute abhaken`}
                        onClick={() => toggle(h)}
                      />
                    ) : (
                      <span key={d} className={`hm-dot${set.has(d) ? " is-on" : ""}`} aria-hidden="true" />
                    ),
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
