"use client";

import { useState, useTransition } from "react";
import { createAreaAction } from "@/app/(app)/journal-actions";
import type { JournalArea } from "@/lib/journal-shared";
import { AreaIcon, JOURNAL_ICONS } from "./icons";

// Kacheln mit Symbol, mehrere wählbar. Oben die häufigsten, „Alle anzeigen“ für den Rest, eigene per Plus.
const TOP = 9;

export function AreaPicker({ areas, selected, onChange, onCreated }: {
  areas: JournalArea[];
  selected: number[];
  onChange: (ids: number[]) => void;
  onCreated: (a: JournalArea) => void;
}) {
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);

  const used = areas.some((a) => a.uses > 0);
  const top = used ? [...areas].sort((a, b) => b.uses - a.uses || a.position - b.position).slice(0, TOP) : areas.slice(0, TOP);
  // Gewählte bleiben immer sichtbar, auch wenn sie nicht zu den häufigsten gehören
  const shown = all ? areas : [...top, ...areas.filter((a) => selected.includes(a.id) && !top.includes(a))];
  const toggle = (id: number) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <div className="jr-areas-wrap">
      {!all && used && <span className="os-card-meta">Deine häufigsten</span>}
      <div className="jr-areas">
        {shown.map((a) => (
          <button
            key={a.id}
            type="button"
            className="jr-area"
            data-color={a.color ?? "grau"}
            aria-pressed={selected.includes(a.id)}
            onClick={() => toggle(a.id)}
          >
            <span className="jr-area-icon"><AreaIcon name={a.icon} /></span>
            <span className="jr-area-name">{a.name}</span>
          </button>
        ))}
        <button type="button" className="jr-area is-add" onClick={() => setAdding(true)} aria-expanded={adding}>
          <span className="jr-area-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </span>
          <span className="jr-area-name">Eigener Bereich</span>
        </button>
      </div>
      {areas.length > shown.length || all ? (
        <button type="button" className="jr-mini jr-all" onClick={() => setAll(!all)}>
          {all ? "Weniger anzeigen" : `Alle anzeigen (${areas.length})`}
        </button>
      ) : null}
      {adding && (
        <NewArea
          onCancel={() => setAdding(false)}
          onCreated={(a) => {
            setAdding(false);
            onCreated(a);
          }}
        />
      )}
    </div>
  );
}

function NewArea({ onCancel, onCreated }: { onCancel: () => void; onCreated: (a: JournalArea) => void }) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("stern");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="jr-new-area">
      <label className="os-field">
        <span className="os-card-meta">Name</span>
        <input className="os-text-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="zum Beispiel Lesen" />
      </label>
      <div className="os-field">
        <span className="os-card-meta">Symbol</span>
        <div className="jr-icon-grid" role="radiogroup" aria-label="Symbol">
          {JOURNAL_ICONS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={icon === k} aria-label={k} className="jr-icon-pick" onClick={() => setIcon(k)}>
              <AreaIcon name={k} size={18} />
            </button>
          ))}
        </div>
      </div>
      {error && <span className="os-error" role="alert">{error}</span>}
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          className="os-btn"
          disabled={pending || !name.trim()}
          onClick={() =>
            start(async () => {
              const r = await createAreaAction({ name, icon, color: null });
              if (!r.ok) setError(r.error);
              else if (r.data) onCreated(r.data);
            })
          }
        >
          Anlegen und wählen
        </button>
        <button type="button" className="os-btn is-ghost" onClick={onCancel}>Abbrechen</button>
      </div>
    </div>
  );
}
