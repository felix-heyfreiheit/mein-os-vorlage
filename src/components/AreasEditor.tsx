"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createArea, deleteArea, renameArea, setAreaColor } from "@/app/(app)/actions";
import { ColorPicker } from "./ColorPicker";
import type { Area } from "@/lib/types";
import { colorKey, colorStyle } from "@/lib/farben";

// Bereiche: feste Liste, die du selten änderst. Löschen nimmt den Bereich nur von Tasks und Projekten weg.
export function AreasEditor({ areas }: { areas: Area[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [picking, setPicking] = useState<number | null>(null);

  async function run(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Das hat nicht geklappt.");
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <ul className="os-list">
        {areas.map((a) => (
          <li key={a.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="os-list-item">
            <button
              type="button"
              className="os-swatch"
              data-color={colorKey(a.color)}
              style={colorStyle(a.color)}
              aria-label={`Farbe für ${a.name} wählen`}
              aria-expanded={picking === a.id}
              title="Farbe wählen"
              onClick={() => setPicking(picking === a.id ? null : a.id)}
            />
            <label htmlFor={`area-${a.id}`} className="sr-only">Name des Bereichs</label>
            <input
              id={`area-${a.id}`}
              className="os-prop-input grow"
              defaultValue={a.name}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== a.name) run(() => renameArea(a.id, v));
              }}
            />
            {confirm === a.id ? (
              <>
                <button type="button" className="os-next-btn os-danger" onClick={() => run(() => deleteArea(a.id))}>Löschen</button>
                <button type="button" className="os-next-btn" onClick={() => setConfirm(null)}>Nein</button>
              </>
            ) : (
              <button type="button" className="os-mini-btn" aria-label={`Bereich ${a.name} löschen`} onClick={() => setConfirm(a.id)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            )}
          </div>
          {picking === a.id && (
            <div style={{ paddingLeft: 14 }}>
              <ColorPicker
                label={`Farbe für ${a.name}`}
                value={a.color}
                onChange={(c) => {
                  setPicking(null);
                  run(() => setAreaColor(a.id, c));
                }}
              />
            </div>
          )}
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const v = name.trim();
          if (!v) return;
          setName("");
          run(() => createArea(v));
        }}
      >
        <label htmlFor="area-new" className="sr-only">Neuer Bereich</label>
        <input id="area-new" className="os-add-input" placeholder="+ Bereich hinzufügen, Enter zum Speichern" value={name} onChange={(e) => setName(e.target.value)} />
      </form>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}
