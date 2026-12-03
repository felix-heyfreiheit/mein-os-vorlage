"use client";

import { useRef, useState } from "react";
import { COLORS, HEX } from "@/lib/farben";

const withHash = (v: string) => (v.trim().startsWith("#") ? v.trim() : `#${v.trim()}`);

// Farbwahl: Palette als runde Felder, dazu eine eigene Farbe per Farbfeld oder Hex-Code. „Keine“ nimmt die Farbe weg.
export function ColorPicker({ value, onChange, label }: { value: string | null; onChange: (v: string | null) => void; label: string }) {
  const custom = value && HEX.test(value) ? value.toLowerCase() : null;
  const [hex, setHex] = useState(custom ?? "");
  const [bad, setBad] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function commit(v: string) {
    const h = withHash(v).toLowerCase();
    if (!v.trim()) return;
    if (!HEX.test(h)) {
      setBad(true);
      return;
    }
    setBad(false);
    setHex(h);
    if (h !== custom) onChange(h);
  }

  return (
    <div className="os-color-picker">
      <div className="os-swatches" role="radiogroup" aria-label={label}>
        <button
          type="button"
          role="radio"
          aria-checked={!value}
          className="os-swatch is-none"
          title="Keine Farbe"
          aria-label="Keine Farbe"
          onClick={() => {
            setHex("");
            onChange(null);
          }}
        />
        {COLORS.map((c) => (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={value === c.key}
            className="os-swatch"
            data-color={c.key}
            title={c.label}
            aria-label={c.label}
            onClick={() => {
              setHex("");
              onChange(c.key);
            }}
          />
        ))}
      </div>
      <div className="os-hex-row">
        <label className="os-swatch is-custom" data-on={custom ? "true" : undefined} title="Eigene Farbe wählen" style={custom ? ({ "--c": custom } as React.CSSProperties) : undefined}>
          <input
            type="color"
            value={HEX.test(hex) ? hex : custom ?? "#888888"}
            aria-label="Eigene Farbe wählen"
            onChange={(e) => {
              const v = e.target.value;
              setHex(v);
              setBad(false);
              // Das Farbfeld meldet jede Bewegung, gespeichert wird erst, wenn es kurz ruht
              if (timer.current) clearTimeout(timer.current);
              timer.current = setTimeout(() => commit(v), 400);
            }}
          />
        </label>
        <input
          className={`os-hex-input${bad ? " is-bad" : ""}`}
          value={hex}
          placeholder="#Hex-Code"
          maxLength={7}
          spellCheck={false}
          aria-label="Eigene Farbe als Hex-Code"
          aria-invalid={bad}
          onChange={(e) => {
            setHex(e.target.value);
            setBad(false);
          }}
          onBlur={() => commit(hex)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit(hex);
            }
          }}
        />
        {bad && <span className="os-error" style={{ fontSize: 12 }}>Format: #1a2b3c</span>}
      </div>
    </div>
  );
}
