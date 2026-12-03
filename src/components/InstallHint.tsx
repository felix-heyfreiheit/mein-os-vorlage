"use client";

import { useEffect, useState } from "react";
import { PROFIL } from "@/profil";

type Where = "installiert" | "iphone" | "mac-chrome" | "mac-safari" | "andere" | "?";

// Anleitung „Als App installieren“, passend zum Gerät, auf dem die Seite gerade offen ist
export function InstallHint() {
  const [where, setWhere] = useState<Where>("?");
  useEffect(() => {
    const ua = navigator.userAgent;
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    // Einmalige Erkennung nach dem Laden (im Server unbekannt)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWhere(standalone ? "installiert" : /iPhone|iPad/.test(ua) ? "iphone" : /Macintosh/.test(ua) ? (/Chrome/.test(ua) ? "mac-chrome" : "mac-safari") : "andere");
  }, []);

  if (where === "?") return null;
  if (where === "installiert") {
    return (
      <p className="os-card-meta" style={{ margin: 0 }}>
        Du nutzt {PROFIL.os} gerade als App. Aktiviere unten die Benachrichtigungen, dann zeigt das App-Symbol auch die Zahl offener Entscheidungen.
      </p>
    );
  }
  const steps: Record<Exclude<Where, "installiert" | "?">, string[]> = {
    iphone: ["In Safari unten auf Teilen tippen (Quadrat mit Pfeil).", "„Zum Home-Bildschirm“ wählen und „Hinzufügen“.", `${PROFIL.os} vom Home-Bildschirm öffnen und dort die Benachrichtigungen aktivieren.`],
    "mac-chrome": ["Rechts in der Adresszeile auf das Symbol „App installieren“ klicken. Oder Menü ⋮ → „Streamen, speichern und teilen“ → „Seite als App installieren“.", "Im Dock mit Rechtsklick „Im Dock behalten“ wählen.", "In der App die Benachrichtigungen aktivieren."],
    "mac-safari": ["Im Menü „Ablage“ auf „Zum Dock hinzufügen…“ klicken.", `${PROFIL.os} aus dem Dock öffnen.`, "In der App die Benachrichtigungen aktivieren."],
    andere: ["Im Browser-Menü „App installieren“ oder „Zum Startbildschirm“ wählen."],
  };
  return (
    <ol className="os-steps">
      {steps[where].map((s) => <li key={s}>{s}</li>)}
    </ol>
  );
}
