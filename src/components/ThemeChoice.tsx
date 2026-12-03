"use client";

import { useSyncExternalStore } from "react";
import { setTheme } from "./ThemeToggle";

type Choice = "system" | "light" | "dark";

function current(): Choice {
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "system";
}

function subscribe(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}

const OPTIONS: { value: Choice; label: string }[] = [
  { value: "system", label: "Wie der Mac" },
  { value: "light", label: "Hell" },
  { value: "dark", label: "Dunkel" },
];

export function ThemeChoice() {
  const choice = useSyncExternalStore(subscribe, current, () => "system" as Choice);
  return (
    <div role="radiogroup" aria-label="Farbschema" style={{ display: "flex", gap: 4, background: "var(--chip)", borderRadius: 999, padding: 4 }}>
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={choice === o.value}
          onClick={() => setTheme(o.value)}
          style={{
            flex: 1,
            border: 0,
            borderRadius: 999,
            padding: "12px",
            fontSize: 13,
            background: choice === o.value ? "var(--card)" : "transparent",
            color: choice === o.value ? "var(--ink)" : "var(--muted)",
            fontWeight: choice === o.value ? 500 : 400,
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
