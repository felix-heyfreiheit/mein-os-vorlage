"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const KEY = "fos-push-hinweis-weg";

// Auf Heute: in der installierten App, solange Benachrichtigungen auf diesem Gerät aus sind
export function PushNudge() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    let hidden = false;
    try {
      hidden = localStorage.getItem(KEY) === "1";
    } catch {}
    const off = "Notification" in window && Notification.permission !== "granted";
    // Erkennung nach dem Laden, im Server unbekannt
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShow(standalone && off && !hidden);
  }, []);
  if (!show) return null;
  return (
    <div className="os-hint" role="status">
      <span className="os-tile-icon" data-color="blau" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
      </span>
      <Link href="/einstellungen/benachrichtigungen" style={{ color: "inherit", textDecoration: "none", flex: 1 }}>
        <strong>Benachrichtigungen aktivieren</strong> für Morgen-Push und Entscheidungen auf diesem Gerät
      </Link>
      <button
        type="button"
        className="os-mini-btn"
        aria-label="Hinweis ausblenden"
        onClick={() => {
          try {
            localStorage.setItem(KEY, "1");
          } catch {}
          setShow(false);
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
  );
}
