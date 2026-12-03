"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveCheckinAction } from "@/app/(app)/ziele-actions";
import { CONFIDENCE, goalProgress, objectiveProgress, type Confidence, type Objective } from "@/lib/ziele-shared";
import { GoalBar, Tracker } from "./ZieleView";

// Wöchentlicher Ziel-Check-in in der Wochenreflexion (20.11.2026: sonntags):
// je Objective die KRs auf Stand bringen, Ampel setzen, ein Satz dazu.
export function ZieleCheckin({ objectives, week, today }: { objectives: Objective[]; week: string; today: string }) {
  const active = objectives.filter((o) => !o.doneAt && !o.archivedAt);
  return (
    <section className="os-card" aria-labelledby="ok-ci-title">
      <div className="os-card-head">
        <h2 id="ok-ci-title" className="os-card-title">Ziel-Check-in</h2>
        <Link href="/ziele" className="os-quick">Ziele</Link>
      </div>
      {active.length === 0 ? (
        <p className="rf-q-hint" style={{ margin: 0 }}>
          Noch keine aktiven Objectives. Leg sie unter <Link href="/ziele">Ziele</Link> an, dann gehst du sie hier jeden Sonntag kurz durch.
        </p>
      ) : (
        <>
          <p className="rf-q-hint" style={{ margin: 0 }}>Stand nachtragen, dann pro Objective ehrlich einschätzen: Schaffst du es bis zum Ende des Zeitraums?</p>
          {active.map((o) => <ObjectiveCheckin key={o.id} o={o} week={week} today={today} />)}
        </>
      )}
    </section>
  );
}

function ObjectiveCheckin({ o, week, today }: { o: Objective; week: string; today: string }) {
  const router = useRouter();
  const saved = o.checkins.find((c) => c.weekStart === week);
  const [confidence, setConfidence] = useState<Confidence | null>(saved?.confidence ?? null);
  const [note, setNote] = useState(saved?.note ?? "");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const p = objectiveProgress(o, today);

  const save = (c: Confidence | null, n: string) =>
    start(async () => {
      setMsg("");
      const r = await saveCheckinAction(o.id, week, { confidence: c, note: n }).catch(() => ({ ok: false as const, error: "Gerade keine Verbindung" }));
      setMsg(r.ok ? "Gespeichert" : r.error);
      if (r.ok) router.refresh();
    });

  return (
    <div className="ok-ci">
      <div className="ok-ci-head">
        <h3 className="ok-ci-title">{o.title}</h3>
        <span className="os-card-meta">{o.krs.length ? `${Math.round(p.pct)} %` : "keine KRs"}</span>
      </div>
      {o.krs.length > 0 && (
        <ul className="ok-ci-krs">
          {o.krs.map((g) => {
            const kp = goalProgress(g, today);
            return (
              <li key={g.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div className="ok-ci-kr">
                  <span>
                    {g.title} <span className="os-card-meta">· {kp.head} {kp.sub}</span>
                  </span>
                  <Tracker goal={g} compact />
                </div>
                {g.kind !== "janein" && <GoalBar pct={kp.pct} expected={kp.expected} label={`${g.title} ${Math.round(kp.pct)} Prozent`} thin />}
              </li>
            );
          })}
        </ul>
      )}
      <div className="ok-ci-row">
        <div className="os-chips" role="radiogroup" aria-label={`Zuversicht für ${o.title}`}>
          {CONFIDENCE.map((c) => (
            <button
              key={c.key}
              type="button"
              role="radio"
              aria-checked={confidence === c.key}
              className={`os-chip${confidence === c.key ? " is-on" : ""}`}
              disabled={pending}
              onClick={() => {
                const next = confidence === c.key ? null : c.key;
                setConfidence(next);
                save(next, note);
              }}
            >
              <span className="os-col-dot" data-color={c.color} />
              {c.label}
            </button>
          ))}
        </div>
        <input
          className="os-text-input"
          aria-label={`Notiz zu ${o.title}`}
          placeholder="Was hilft, was bremst? (ein Satz)"
          maxLength={1000}
          value={note}
          onChange={(e) => { setNote(e.target.value); setMsg(""); }}
          onBlur={() => note !== (saved?.note ?? "") && save(confidence, note)}
        />
        <span className="os-saved" role="status">{msg}</span>
      </div>
    </div>
  );
}
