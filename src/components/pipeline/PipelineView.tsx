"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { markContactAction, saveDealRuleAction, syncPipelineAction } from "@/app/(app)/pipeline-actions";
import { euro, fmtDay } from "@/lib/format";
import type { Deal } from "@/lib/pipeline";
import { phaseTone } from "@/lib/pipeline-phases";
import { PipelineKanban } from "./PipelineKanban";


export function kontaktText(d: Deal): string {
  if (d.tageSeitKontakt === null) return "unbekannt";
  if (d.tageSeitKontakt === 0) return "heute";
  if (d.tageSeitKontakt === 1) return "gestern";
  return `vor ${d.tageSeitKontakt} Tagen`;
}

function wertText(d: Deal): string {
  const parts: string[] = [];
  if (d.auftragswert != null) parts.push(euro(d.auftragswert));
  if (d.monatlich) parts.push(`+ ${euro(d.monatlich)}/Monat`);
  return parts.join(" ") || "offen";
}

// Regel pro Deal: was zum Ziel zählt. Notion bleibt unverändert.
function RuleEditor({ d, onDone }: { d: Deal; onDone: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({
    zielWert: d.zielWert != null ? String(d.zielWert) : "",
    monatlich: d.monatlich != null ? String(d.monatlich) : "",
    laufzeitMonate: d.laufzeitMonate != null ? String(d.laufzeitMonate) : "",
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="os-pipe-rule"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await saveDealRuleAction(d.id, v);
          if (!r.ok) return setError(r.error);
          onDone();
          router.refresh();
        });
      }}
    >
      <div className="os-field">
        <label htmlFor={`zw-${d.id}`}>Zählt zum Ziel (€)</label>
        <input id={`zw-${d.id}`} className="os-text-input" inputMode="numeric" value={v.zielWert} onChange={(e) => setV({ ...v, zielWert: e.target.value })} placeholder={d.auftragswert != null ? `wie Notion: ${d.auftragswert}` : "zum Beispiel 8000"} />
      </div>
      <div className="os-field">
        <label htmlFor={`mo-${d.id}`}>Betreuung pro Monat (€)</label>
        <input id={`mo-${d.id}`} className="os-text-input" inputMode="numeric" value={v.monatlich} onChange={(e) => setV({ ...v, monatlich: e.target.value })} placeholder="leer = keine" />
      </div>
      <div className="os-field">
        <label htmlFor={`lz-${d.id}`}>Feste Laufzeit (Monate)</label>
        <input id={`lz-${d.id}`} className="os-text-input" inputMode="numeric" value={v.laufzeitMonate} onChange={(e) => setV({ ...v, laufzeitMonate: e.target.value })} placeholder="leer = offen, zählt nicht" />
      </div>
      <div className="os-dialog-row">
        <button type="submit" className="os-btn" disabled={pending}>Speichern</button>
        <button type="button" className="os-next-btn is-md" onClick={onDone}>Abbrechen</button>
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <p className="os-card-meta" style={{ margin: 0 }}>
        Monatsbetreuungen zählen nur mit fester Laufzeit. Ohne Laufzeit stehen sie unter dem Balken als laufende Betreuung.
      </p>
    </form>
  );
}

export type PipelineAnsicht = "kanban" | "tabelle";

function setUrl(ansicht: PipelineAnsicht) {
  const url = new URL(window.location.href);
  if (ansicht === "kanban") url.searchParams.delete("ansicht");
  else url.searchParams.set("ansicht", ansicht);
  window.history.replaceState(null, "", url.pathname + url.search);
}

export function PipelineView({ deals, syncProblem, initialView = "kanban" }: { deals: Deal[]; syncProblem: string | null; initialView?: PipelineAnsicht }) {
  const router = useRouter();
  const [view, setView] = useState<PipelineAnsicht>(initialView);
  const [open, setOpen] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const closed = deals.filter((d) => d.phase === "Abgeschlossen" || d.phase === "Verloren");
  const visible = showClosed ? deals : deals.filter((d) => !closed.includes(d));
  const opened = view === "kanban" ? visible.find((d) => d.id === open) ?? null : null;

  const sync = () =>
    start(async () => {
      const r = await syncPipelineAction();
      setMsg(r.ok ? `Abgeglichen, ${r.data?.count ?? 0} Deals` : r.error);
      router.refresh();
    });

  const switchTo = (v: PipelineAnsicht) => {
    setView(v);
    setOpen(null);
    setUrl(v);
  };

  return (
    <>
      <section className="os-card" aria-labelledby="deals" style={{ opacity: pending ? 0.85 : 1 }}>
        <div className="os-card-head">
          <h2 id="deals" className="os-card-title">Deals</h2>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <div className="os-seg" role="group" aria-label="Ansicht">
              <button type="button" aria-pressed={view === "kanban"} onClick={() => switchTo("kanban")}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="7" rx="1.5" /></svg>
                Kanban
              </button>
              <button type="button" aria-pressed={view === "tabelle"} onClick={() => switchTo("tabelle")}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
                Tabelle
              </button>
            </div>
            {closed.length > 0 && (
              <button type="button" className="os-next-btn" onClick={() => setShowClosed(!showClosed)}>
                {showClosed ? "Abgeschlossene ausblenden" : `Abgeschlossene zeigen (${closed.length})`}
              </button>
            )}
            <button type="button" className="os-next-btn" onClick={sync} disabled={pending}>Jetzt abgleichen</button>
          </div>
        </div>
        {msg && <span className="os-saved" role="status">{msg}</span>}
        {syncProblem && <p className="os-error" role="alert" style={{ margin: 0 }}>{syncProblem}</p>}
        {visible.length === 0 ? (
          <div className="os-empty">
            <strong>Keine offenen Deals</strong>
            <span>Sobald in Notion ein Deal in der Pipeline steht, taucht er hier nach dem nächsten Abgleich auf.</span>
          </div>
        ) : view === "tabelle" ? (
          <div className="os-table-wrap">
            <table className="os-table os-pipe-table">
              <thead>
                <tr>
                  <th>Kunde</th>
                  <th>Phase</th>
                  <th>Auftragswert</th>
                  <th>Zählt</th>
                  <th>Nächster Schritt</th>
                  <th>Letzter Kontakt</th>
                  <th aria-label="Aktionen" />
                </tr>
              </thead>
              <tbody>
                {visible.map((d) => (
                  <FragmentRow key={d.id} d={d} open={open === d.id} onToggle={() => setOpen(open === d.id ? null : d.id)} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="os-card-meta" style={{ margin: 0 }}>
            Die Phase änderst du in Notion, das OS liest nur. Karte anklicken für Details und was zum Ziel zählt.
          </p>
        )}
      </section>
      {view === "kanban" && visible.length > 0 && (
        <PipelineKanban deals={visible} open={open} onOpen={(id) => setOpen(open === id ? null : id)} />
      )}
      {opened && <DealDetail d={opened} onClose={() => setOpen(null)} />}
    </>
  );
}

// Details zu einer Kanban-Karte
function DealDetail({ d, onClose }: { d: Deal; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <section className="os-card" aria-labelledby={`deal-${d.id}`}>
      <div className="os-card-head">
        <h2 id={`deal-${d.id}`} className="os-card-title">
          {d.kunde} <span className="os-tag os-pipe-tag" style={{ "--c": phaseTone(d.phase) } as React.CSSProperties}>{d.phase}</span>
        </h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="os-next-btn"
            disabled={pending || d.tageSeitKontakt === 0}
            title="Setzt den letzten Kontakt auf heute (nur im OS)"
            onClick={() => start(async () => { await markContactAction(d.id); router.refresh(); })}
          >
            Kontakt heute
          </button>
          {d.url && <a className="os-next-btn" href={d.url} target="_blank" rel="noreferrer">In Notion</a>}
          <button type="button" className="os-next-btn" onClick={onClose}>Schließen</button>
        </div>
      </div>
      <div className="os-pipe-meta">
        <span>Auftragswert: {wertText(d)}</span>
        <span>Zählt: {euro(d.zaehlt)}</span>
        <span>Letzter Kontakt: {kontaktText(d)}</span>
        {d.naechsterTermin && <span>Termin: {fmtDay(d.naechsterTermin)}</span>}
        {d.quelle && <span>Quelle: {d.quelle}</span>}
        {d.eingang && <span>Eingang: {fmtDay(d.eingang)}</span>}
        {d.verantwortlich && <span>Verantwortlich: {d.verantwortlich}</span>}
      </div>
      {d.naechsterSchritt && <p style={{ margin: 0 }}>Nächster Schritt: {d.naechsterSchritt}</p>}
      <RuleEditor key={d.id} d={d} onDone={onClose} />
    </section>
  );
}

function FragmentRow({ d, open, onToggle }: { d: Deal; open: boolean; onToggle: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <>
      <tr className={`${d.liegt ? "is-stale" : ""}${open ? " is-selected" : ""}`} onClick={onToggle}>
        <td className="is-title">
          {d.kunde}
          {d.leistung && <div className="os-card-meta">{d.leistung}</div>}
        </td>
        <td><span className="os-tag os-pipe-tag" style={{ "--c": phaseTone(d.phase) } as React.CSSProperties}>{d.phase}</span></td>
        <td style={{ whiteSpace: "nowrap" }}>{wertText(d)}</td>
        <td style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
          {euro(d.zaehlt)}
          {d.zielWert != null && <div className="os-card-meta">eigene Regel</div>}
        </td>
        <td className="os-pipe-step">{d.naechsterSchritt || <span className="os-card-meta">nicht eingetragen</span>}</td>
        <td style={{ whiteSpace: "nowrap" }}>
          {d.liegt && <span className="os-pipe-stale">liegt</span>} {kontaktText(d)}
          {d.naechsterTermin && <div className="os-card-meta">Termin {fmtDay(d.naechsterTermin)}</div>}
        </td>
        <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: "nowrap" }}>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button
              type="button"
              className="os-next-btn"
              disabled={pending || d.tageSeitKontakt === 0}
              title="Setzt den letzten Kontakt auf heute (nur im OS)"
              onClick={() => start(async () => { await markContactAction(d.id); router.refresh(); })}
            >
              Kontakt heute
            </button>
            {d.url && <a className="os-next-btn" href={d.url} target="_blank" rel="noreferrer">In Notion</a>}
          </div>
        </td>
      </tr>
      {open && (
        <tr className="os-pipe-detail">
          <td colSpan={7} onClick={(e) => e.stopPropagation()}>
            <div className="os-pipe-meta">
              {d.quelle && <span>Quelle: {d.quelle}</span>}
              {d.eingang && <span>Eingang: {fmtDay(d.eingang)}</span>}
              {d.verantwortlich && <span>Verantwortlich: {d.verantwortlich}</span>}
            </div>
            <RuleEditor d={d} onDone={onToggle} />
          </td>
        </tr>
      )}
    </>
  );
}
