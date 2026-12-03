"use client";

import { euro } from "@/lib/format";
import type { Deal } from "@/lib/pipeline";
import { PHASES, leistungTone, phaseTone, splitLeistung } from "@/lib/pipeline-phases";
import { kontaktText } from "./PipelineView";

// Deals als Spalten je Phase. Nur Ansicht: die Phase ändert sich in Notion, das OS liest nur.
export function PipelineKanban({ deals, open, onOpen }: { deals: Deal[]; open: string | null; onOpen: (id: string) => void }) {
  const known = PHASES as readonly string[];
  const extra = [...new Set(deals.map((d) => d.phase).filter((p) => !known.includes(p)))];
  const phases = [...known, ...extra].filter((p) => deals.some((d) => d.phase === p) || !["Abgeschlossen", "Verloren"].includes(p));

  return (
    <div className="os-board">
      <div className="os-board-inner">
        {phases.map((phase) => {
          const list = deals.filter((d) => d.phase === phase);
          const sum = list.reduce((a, d) => a + (d.zielWert ?? d.auftragswert ?? 0), 0);
          return (
            <section key={phase} className="os-col os-pipe-col" aria-label={phase}>
              <div className="os-col-head">
                <span className="os-col-dot" style={{ background: phaseTone(phase), width: 10, height: 10, border: 0 }} />
                <h2>{phase}</h2>
                <span className="os-col-count">{list.length}</span>
              </div>
              {sum > 0 && <div className="os-pipe-col-sum">{euro(sum)}</div>}
              {list.map((d) => (
                <div
                  key={d.id}
                  className={`os-card-task os-pipe-card${d.liegt ? " is-stale" : ""}${open === d.id ? " is-selected" : ""}`}
                  role="button"
                  tabIndex={0}
                  aria-expanded={open === d.id}
                  aria-label={`${d.kunde} öffnen`}
                  onClick={() => onOpen(d.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpen(d.id);
                    }
                  }}
                >
                  <div className="os-card-task-title">{d.kunde}</div>
                  {d.naechsterSchritt && <div className="os-card-task-stand">{d.naechsterSchritt}</div>}
                  <div className="os-card-task-meta">
                    {(d.auftragswert != null || d.zielWert != null) && <span className="os-tag">{euro(d.zielWert ?? d.auftragswert ?? 0)}</span>}
                    {d.monatlich ? <span className="os-tag">+ {euro(d.monatlich)}/Monat</span> : null}
                    {splitLeistung(d.leistung).map((l) => (
                      <span key={l} className="os-tag os-pipe-tag" style={{ "--c": leistungTone(l) } as React.CSSProperties}>{l}</span>
                    ))}
                  </div>
                  <div className="os-card-meta">
                    {d.liegt && <span className="os-pipe-stale">liegt</span>} Kontakt {kontaktText(d)}
                  </div>
                </div>
              ))}
              {list.length === 0 && <div className="os-card-meta" style={{ padding: "4px 8px" }}>Leer</div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
