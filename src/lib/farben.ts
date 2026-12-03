import type React from "react";

// Farbpalette für Bereiche, Projekte und Spalten. In der Datenbank steht nur der Schlüssel,
// die Farbwerte stehen im CSS (app.css, [data-color]) und lassen sich dort für hell und dunkel anpassen.
export const COLORS = [
  { key: "grau", label: "Grau" },
  { key: "rot", label: "Rot" },
  { key: "orange", label: "Orange" },
  { key: "gelb", label: "Gelb" },
  { key: "gruen", label: "Grün" },
  { key: "tuerkis", label: "Türkis" },
  { key: "blau", label: "Blau" },
  { key: "indigo", label: "Indigo" },
  { key: "violett", label: "Violett" },
  { key: "pink", label: "Pink" },
  { key: "braun", label: "Braun" },
] as const;

export type ColorKey = (typeof COLORS)[number]["key"];


// Eigene Farben als Hex-Code (#1a2b3c) sind auch erlaubt
export const HEX = /^#[0-9a-fA-F]{6}$/;

export function isColor(v: unknown): v is string {
  return typeof v === "string" && (COLORS.some((c) => c.key === v) || HEX.test(v));
}

// Für das Markup: Paletten-Schlüssel als data-color, eigene Farbe zusätzlich als CSS-Variable
export function colorKey(c: string | null | undefined): string | undefined {
  if (!c) return undefined;
  return HEX.test(c) ? "eigen" : c;
}
export function colorStyle(c: string | null | undefined): React.CSSProperties | undefined {
  return c && HEX.test(c) ? ({ "--c": c } as React.CSSProperties) : undefined;
}
