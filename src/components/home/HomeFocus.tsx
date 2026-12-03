"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { finishFocus } from "@/app/(app)/fokus-actions";
import { clock } from "@/lib/dauer";
import { setTaskDoneOffline } from "@/lib/offline/actions";
import { applyTimer, toggleTimer, useTimer } from "@/components/fokus/timer";

// Dunkle Fokus-Kachel auf der Startseite (20.11.2026, Stil Route 1): die wichtigste Aufgabe für heute
// mit großer Uhr, Starten/Pausieren und Erledigt. Gleicher Timer wie auf der Fokus-Seite und am Board.
type Props = {
  task: { id: number; title: string; sub: string; focusSeconds: number; focusSince: string | null } | null;
  next: { id: number; title: string }[];
  done: number;
  planned: number;
  resume: { href: string; title: string; note: string } | null;
};

export function HomeFocus({ task, next, done, planned, resume }: Props) {
  const router = useRouter();
  const { running, seconds } = useTimer(task ? `t${task.id}` : "x-none", task?.focusSeconds ?? 0, task?.focusSince ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const segments = Math.min(Math.max(planned, 1), 8);

  async function complete() {
    if (!task || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (running) {
        const r = await finishFocus(task.id);
        if (!r.ok) return setError(r.error);
        applyTimer({ running: null, key: `t${task.id}`, total: seconds });
      } else {
        await setTaskDoneOffline(task.id, true);
      }
      router.refresh();
    } catch {
      setError("Nicht gespeichert");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="hm-t is-hero hm-focus" aria-labelledby="hm-focus-title">
      <div className="hm-th">
        <h2 id="hm-focus-title" className="hm-chip is-on-hero"><i />Plan für heute</h2>
        <span className="hm-meta">{planned ? `${done} von ${planned}` : ""}</span>
        <Link href="/tasks?ansicht=planen" className="hm-arrow is-on-hero" aria-label="Woche planen"><ArrowIcon /></Link>
      </div>

      {task ? (
        <>
          <Link href={`/fokus?task=${task.id}`} className="hm-focus-task">
            <span className="hm-meta">{running ? "Läuft" : "Jetzt dran"}{task.sub ? ` · ${task.sub}` : ""}</span>
            <strong>{task.title}</strong>
          </Link>
          <div className="hm-focus-clock">
            <span className="hm-focus-time">{clock(seconds)}</span>
            <button
              type="button"
              className="hm-round is-sea"
              aria-label={running ? "Pausieren" : "Starten"}
              onClick={async () => {
                const e = await toggleTimer(task.id, () => router.refresh());
                if (e) setError(e);
              }}
            >
              {running ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>
              )}
            </button>
            <button type="button" className="hm-round is-outline" aria-label="Erledigt" onClick={complete} disabled={busy}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
            </button>
          </div>
          {planned > 0 && (
            <div className="hm-segs" role="meter" aria-valuemin={0} aria-valuemax={planned} aria-valuenow={done} aria-label="Heute erledigt">
              {Array.from({ length: segments }, (_, i) => <span key={i} className={i < Math.round((done / planned) * segments) ? "is-on" : ""} />)}
            </div>
          )}
        </>
      ) : (
        <div className="hm-focus-task">
          <span className="hm-meta">{done ? "Alles für heute erledigt" : "Noch nichts eingeplant"}</span>
          <Link href="/tasks?ansicht=planen" className="hm-pill is-sea">Tag planen</Link>
        </div>
      )}

      {error && <span className="hm-meta" role="alert">{error}</span>}

      <div className="hm-focus-next">
        {resume && !running && (
          <Link href={resume.href} className="hm-focus-resume">
            <span className="hm-meta">Weiter bei {resume.title}</span>
            <span>{resume.note}</span>
          </Link>
        )}
        {next.map((n, i) => (
          <Link key={n.id} href={`/fokus?task=${n.id}`} className="hm-meta hm-focus-after">{i === 0 ? "Danach: " : ""}{n.title}</Link>
        ))}
      </div>
    </section>
  );
}

export function ArrowIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>
  );
}
