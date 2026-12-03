"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { doneDecision, snoozeDecision, unsnoozeDecision } from "@/app/(app)/inbox-actions";
import { colorKey, colorStyle } from "@/lib/farben";
import { TZ } from "@/lib/format";
import type { Decision } from "@/lib/inbox";

function since(iso: string, now: number): string {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (m < 60) return `seit ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `seit ${h} Std.`;
  const d = Math.round(h / 24);
  return d === 1 ? "seit gestern" : `seit ${d} Tagen`;
}

// Entscheidungs-Inbox: oben, was wirklich auf dich wartet (blockierte zuerst), darunter fertige Arbeit zum Ansehen
export function InboxView({ items, snoozed, nextLabel, now }: { items: Decision[]; snoozed: Decision[]; nextLabel: string | null; now: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [gone, setGone] = useState<Set<number>>(new Set());
  const t = new Date(now).getTime();
  const act = (taskId: number, fn: (id: number) => Promise<{ ok: boolean }>) => {
    setGone((g) => new Set(g).add(taskId));
    start(async () => {
      await fn(taskId);
      router.refresh();
    });
  };
  const visible = items.filter((d) => !gone.has(d.taskId));
  const decide = visible.filter((d) => d.needsYou);
  const look = visible.filter((d) => !d.needsYou);

  // Entscheidungen ganz in Petrol, blockierte mit rotem Punkt im Etikett, fertige Arbeit als normale Karte
  const card = (d: Decision) => (
    <article key={d.taskId} className={`os-card os-decision${d.needsYou ? " is-filled" : ""}`}>
      <div className="os-decision-head">
        <span className={`os-decision-kind${d.blocked ? " is-blocked" : ""}`}>
          {d.blocked ? "Blockiert" : d.needsYou ? "Braucht dich" : "Fertig"}
        </span>
        <span className="os-card-meta">{since(d.waitingSince, t)}</span>
        {d.project && <span className="os-tag" data-color={colorKey(d.projectColor)} style={colorStyle(d.projectColor)}>{d.project}</span>}
      </div>
      <h2 className="os-decision-title">{d.title}</h2>
      {d.question && <p className="os-decision-question">{d.question}</p>}
      {d.stand && !(d.question && d.stand.includes(d.question)) && <p className="os-decision-stand">{d.stand}</p>}
      <div className="os-dialog-row">
        {d.link && (
          <a className="os-btn" href={d.link}>{d.needsYou ? "In Claude antworten" : "Chat öffnen"}</a>
        )}
        <Link className="os-next-btn is-md" href={`/tasks?task=${d.taskId}`}>Karte öffnen</Link>
        <span style={{ flex: 1 }} />
        {d.needsYou && (
          <button type="button" className="os-next-btn is-md" onClick={() => act(d.taskId, snoozeDecision)} title={nextLabel ? `Bis ${nextLabel}` : "3 Stunden"}>
            Später{nextLabel ? ` (${nextLabel})` : ""}
          </button>
        )}
        <button type="button" className="os-next-btn is-md" onClick={() => act(d.taskId, doneDecision)}>Erledigt</button>
      </div>
    </article>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, opacity: pending ? 0.85 : 1 }}>
      {decide.length === 0 ? (
        <section className="os-card">
          <div className="os-empty">
            <strong>Nichts zu entscheiden</strong>
            <span>Hier landet nur, was wirklich auf dich wartet: Claude hat eine Rückfrage, braucht eine Freigabe, oder die Nachtschicht braucht dich.</span>
          </div>
        </section>
      ) : (
        decide.map(card)
      )}

      {look.length > 0 && (
        <>
          <h2 className="os-section-title os-inbox-group">Fertig zum Ansehen <span className="os-card-meta">{look.length}</span></h2>
          {look.map(card)}
        </>
      )}

      {snoozed.length > 0 && (
        <section className="os-card" aria-labelledby="snoozed">
          <h2 id="snoozed" className="os-section-title">Zurückgestellt</h2>
          <ul className="os-list">
            {snoozed.map((d) => (
              <li key={d.taskId} className="os-list-item">
                <span className="grow">{d.title}</span>
                <span className="os-card-meta">
                  bis {new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(d.snoozedUntil!))}
                </span>
                <button type="button" className="os-next-btn" onClick={() => act(d.taskId, unsnoozeDecision)}>Jetzt</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
