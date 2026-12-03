"use client";

import { useRef, useState, type InputHTMLAttributes, type RefObject } from "react";
import { colorKey, colorStyle } from "@/lib/farben";
import type { Area, ProjectRef } from "@/lib/types";

export type TitlePick = { projectId?: number | null; areaId?: number | null };

type Option = { kind: "projekt" | "bereich"; id: number; name: string; color: string | null };

// Kürzel beim Tippen (Karte 99): „#“ wählt ein Projekt, „/“ einen Bereich. Zählt nur am Anfang oder nach einem Leerzeichen,
// damit „1/2“ oder „Video #5“ ohne Treffer normaler Text bleiben. Der Suchtext darf Leerzeichen enthalten (Projektnamen).
function trigger(text: string, caret: number): { start: number; kind: Option["kind"]; query: string } | null {
  const m = /(^|\s)([#/])([^#/\n]{0,40})$/.exec(text.slice(0, caret));
  if (!m) return null;
  return { start: m.index + m[1].length, kind: m[2] === "#" ? "projekt" : "bereich", query: m[3].trim().toLowerCase() };
}

export function TitleInput({
  value,
  onValueChange,
  onPick,
  projects,
  areas,
  projectId,
  areaId,
  showPicked = false,
  inputRef,
  onKeyDown,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onValueChange: (v: string) => void;
  onPick: (p: TitlePick) => void;
  projects: ProjectRef[];
  areas: Area[];
  projectId?: number | null;
  areaId?: number | null;
  showPicked?: boolean; // gewähltes Projekt und Bereich als Chips unter dem Feld (Spalte, dort gibt es keine Auswahlfelder)
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState<string | null>(null); // Esc blendet die Liste für genau diesen Text aus
  const fallback = useRef<HTMLInputElement | null>(null);
  const own = inputRef ?? fallback;

  const t = closed === value ? null : trigger(value, caret);
  const options: Option[] = !t
    ? []
    : (t.kind === "projekt"
        ? projects.map((p) => ({ kind: "projekt" as const, id: p.id, name: p.title, color: p.color }))
        : areas.map((a) => ({ kind: "bereich" as const, id: a.id, name: a.name, color: a.color })))
        .filter((o) => o.name.toLowerCase().includes(t.query))
        .sort((a, b) => Number(!a.name.toLowerCase().startsWith(t.query)) - Number(!b.name.toLowerCase().startsWith(t.query)))
        .slice(0, 6);
  const open = options.length > 0;
  const sel = Math.min(active, options.length - 1);

  function pick(o: Option) {
    if (!t) return;
    const before = value.slice(0, t.start).replace(/\s+$/, "");
    const after = value.slice(caret).replace(/^\s+/, "");
    const next = before && after ? `${before} ${after}` : before || after;
    const pos = before.length + (before && after ? 1 : 0);
    onValueChange(before && !after ? `${next} ` : next);
    onPick(o.kind === "projekt" ? { projectId: o.id } : { areaId: o.id });
    setActive(0);
    const nextCaret = before && !after ? pos + 1 : pos;
    setCaret(nextCaret);
    requestAnimationFrame(() => {
      own.current?.focus({ preventScroll: true });
      own.current?.setSelectionRange(nextCaret, nextCaret);
    });
  }

  const project = projects.find((p) => p.id === projectId);
  const area = areas.find((a) => a.id === areaId);
  const listId = `${rest.id ?? "title"}-vorschlaege`;

  return (
    <>
      <input
        {...rest}
        ref={own}
        value={value}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${listId}-${sel}` : undefined}
        onChange={(e) => {
          onValueChange(e.target.value);
          setCaret(e.target.selectionStart ?? e.target.value.length);
          setActive(0);
          setClosed(null);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? value.length)}
        onKeyDown={(e) => {
          if (open && !e.nativeEvent.isComposing) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((sel + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              pick(options[sel]);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setClosed(value);
              return;
            }
          }
          onKeyDown?.(e);
        }}
      />
      {open && (
        <div className="os-suggest" id={listId} role="listbox" aria-label={t?.kind === "projekt" ? "Projekte" : "Bereiche"}>
          <span className="os-suggest-note">{t?.kind === "projekt" ? "Projekt" : "Bereich"}</span>
          {options.map((o, i) => (
            <button
              key={`${o.kind}-${o.id}`}
              id={`${listId}-${i}`}
              type="button"
              role="option"
              aria-selected={i === sel}
              // Fokus bleibt im Feld, am Handy bleibt die Tastatur offen
              onPointerDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(o)}
            >
              <span className="os-col-dot" data-color={colorKey(o.color)} style={colorStyle(o.color)} />
              <span className="os-suggest-name">{o.name}</span>
            </button>
          ))}
        </div>
      )}
      {showPicked && (project || area) && (
        <div className="os-suggest-picked">
          {project && (
            <button type="button" className="os-filter-pill" onPointerDown={(e) => e.preventDefault()} onClick={() => onPick({ projectId: null })} aria-label={`Projekt ${project.title} entfernen`}>
              <span className="os-col-dot" data-color={colorKey(project.color)} style={colorStyle(project.color)} />
              {project.title}
              <span aria-hidden="true">×</span>
            </button>
          )}
          {area && (
            <button type="button" className="os-filter-pill" onPointerDown={(e) => e.preventDefault()} onClick={() => onPick({ areaId: null })} aria-label={`Bereich ${area.name} entfernen`}>
              <span className="os-col-dot" data-color={colorKey(area.color)} style={colorStyle(area.color)} />
              {area.name}
              <span aria-hidden="true">×</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}
