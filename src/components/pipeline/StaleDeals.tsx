"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { markContactAction, snoozeDealAction } from "@/app/(app)/pipeline-actions";
import { euro } from "@/lib/format";
import type { Deal } from "@/lib/pipeline";
import { phaseTone } from "@/lib/pipeline-phases";

// Deals, die zu lange liegen, als Karten in der Entscheidungs-Inbox
export function StaleDeals({ deals, nextLabel }: { deals: Deal[]; nextLabel: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [gone, setGone] = useState<Set<string>>(new Set());
  const act = (id: string, fn: (id: string) => Promise<{ ok: boolean }>) => {
    setGone((g) => new Set(g).add(id));
    start(async () => {
      await fn(id);
      router.refresh();
    });
  };
  const visible = deals.filter((d) => !gone.has(d.id));
  if (!visible.length) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, opacity: pending ? 0.85 : 1 }}>
      {visible.map((d) => (
        <article key={d.id} className="os-card os-decision is-filled">
          <div className="os-decision-head">
            <span className="os-decision-kind">Deal liegt</span>
            <span className="os-card-meta">seit {d.tageSeitKontakt} Tagen kein Kontakt</span>
            <span className="os-tag os-pipe-tag" style={{ "--c": phaseTone(d.phase) } as React.CSSProperties}>{d.phase}</span>
          </div>
          <h2 className="os-decision-title">{d.kunde}{d.zaehlt ? ` · ${euro(d.zaehlt)}` : ""}</h2>
          <p className="os-decision-question">{d.naechsterSchritt ? `Nächster Schritt: ${d.naechsterSchritt}` : "Kein nächster Schritt eingetragen. Nachfassen oder in Notion abschließen?"}</p>
          <div className="os-dialog-row">
            {d.url && <a className="os-btn" style={{ textDecoration: "none" }} href={d.url} target="_blank" rel="noreferrer">In Notion öffnen</a>}
            <Link className="os-next-btn is-md" href="/pipeline">Zur Pipeline</Link>
            <span style={{ flex: 1 }} />
            <button type="button" className="os-next-btn is-md" onClick={() => act(d.id, snoozeDealAction)} title={nextLabel ? `Bis ${nextLabel}` : "Einen Tag"}>
              Später{nextLabel ? ` (${nextLabel})` : ""}
            </button>
            <button type="button" className="os-next-btn is-md" onClick={() => act(d.id, markContactAction)}>Kontakt heute</button>
          </div>
        </article>
      ))}
    </div>
  );
}
