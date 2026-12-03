"use client";

import { useSyncExternalStore } from "react";
import { IconMoon, IconSun } from "./icons";

type Theme = "light" | "dark";

function effectiveTheme(): Theme {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function subscribe(onChange: () => void) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", onChange);
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => {
    mq.removeEventListener("change", onChange);
    obs.disconnect();
  };
}

export function setTheme(theme: Theme | "system") {
  try {
    if (theme === "system") localStorage.removeItem("fos-theme");
    else localStorage.setItem("fos-theme", theme);
  } catch {
    // Speicher nicht verfügbar, dann gilt die Wahl nur bis zum Neuladen
  }
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

// Schaltet zwischen hell und dunkel. Ohne Wahl folgt Mein OS dem Mac.
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, effectiveTheme, () => "light" as Theme);
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="os-icon-btn"
      onClick={() => setTheme(next)}
      aria-label={next === "dark" ? "Dunkles Design einschalten" : "Helles Design einschalten"}
    >
      {theme === "dark" ? <IconSun /> : <IconMoon />}
    </button>
  );
}
