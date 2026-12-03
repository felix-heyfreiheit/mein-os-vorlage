"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { deleteCalendarEvent } from "@/app/(app)/kalender-actions";
import { CAL_OFFLINE, isOnline } from "@/lib/offline/net";
import type { CalEvent } from "@/lib/types";
import { dayParts, eventTimeLabel, zoned } from "@/lib/zeit";

// Google liefert Beschreibungen oft als HTML. Hier wird daraus schlichter Text.
function plain(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function EventDialog({ ev, onClose }: { ev: CalEvent; onClose: () => void }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const day = ev.allDay ? ev.start : zoned(new Date(ev.start)).date;
  const time = eventTimeLabel(ev);
  // Enthält die Zeitangabe schon Tage (mehrtägig), bleibt sie so, sonst kommt der Tag davor
  const when = time.includes(",") ? time : `${dayParts(day).long}, ${time}`;
  const description = plain(ev.description);

  async function remove() {
    setBusy(true);
    setError(null);
    const r = isOnline() ? await deleteCalendarEvent(ev.calendarId, ev.id).catch(() => ({ ok: false as const, error: CAL_OFFLINE })) : { ok: false as const, error: CAL_OFFLINE };
    if (!r.ok) {
      setError(r.error);
      setBusy(false);
      return;
    }
    onClose();
    router.refresh();
  }

  return (
    <div className="os-dialog-wrap" onClick={onClose}>
      <div className="os-dialog" role="dialog" aria-modal="true" aria-labelledby="ev-title" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }} className="os-card-meta">
          <span className="os-dot-c" style={{ "--c": ev.color } as React.CSSProperties} />
          {ev.calendarName}
          <span style={{ flex: 1 }} />
          <button type="button" className="os-mini-btn" aria-label="Schließen" onClick={onClose}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <h2 id="ev-title" style={{ margin: 0, fontSize: 22, letterSpacing: "-0.02em", lineHeight: 1.25 }}>{ev.title}</h2>
        <p style={{ margin: 0, fontSize: 14 }}>{when}</p>
        {ev.location && <p className="os-card-meta" style={{ margin: 0 }}>{ev.location}</p>}
        {ev.response && ev.response !== "accepted" && (
          <p className="os-card-meta" style={{ margin: 0 }}>
            {ev.response === "declined" ? "Du hast abgesagt." : ev.response === "tentative" ? "Du hast mit Vielleicht geantwortet." : "Du hast noch nicht geantwortet."}
          </p>
        )}
        {ev.busyOnly && (
          <p className="os-card-meta" style={{ margin: 0 }}>Für diesen Kalender sind nur belegte Zeiten freigegeben, keine Details.</p>
        )}
        {description && <div className="os-ev-desc">{description}</div>}
        {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
        <div className="os-dialog-row" style={{ alignItems: "center" }}>
          {ev.meetLink && (
            <a className="os-btn" style={{ textDecoration: "none" }} href={ev.meetLink} target="_blank" rel="noreferrer">
              Beitreten
            </a>
          )}
          {ev.htmlLink && (
            <a className="os-next-btn is-md" href={ev.htmlLink} target="_blank" rel="noreferrer">
              In Google Kalender öffnen
            </a>
          )}
          <span style={{ flex: 1 }} />
          {ev.writable &&
            (confirm ? (
              <>
                <span className="os-card-meta">Wirklich löschen? Gäste bekommen eine Absage.</span>
                <button type="button" className="os-next-btn is-md os-danger" disabled={busy} onClick={remove}>
                  Löschen
                </button>
                <button type="button" className="os-next-btn is-md" onClick={() => setConfirm(false)}>
                  Nein
                </button>
              </>
            ) : (
              <button type="button" className="os-next-btn is-md" onClick={() => setConfirm(true)}>
                Löschen
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}
