"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createCalendarEvent } from "@/app/(app)/kalender-actions";
import { CAL_OFFLINE, isOnline } from "@/lib/offline/net";
import type { CalendarInfo } from "@/lib/types";
import { hhmm } from "@/lib/zeit";

export type NewEventDraft = { date: string; start: string; end: string; allDay?: boolean };

const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

export function NewEventDialog({ draft, calendars, onClose }: { draft: NewEventDraft; calendars: CalendarInfo[]; onClose: () => void }) {
  const router = useRouter();
  const writable = calendars.filter((c) => c.writable && !c.person);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(draft.date);
  const [allDay, setAllDay] = useState(!!draft.allDay);
  const [start, setStart] = useState(draft.start);
  const [end, setEnd] = useState(draft.end);
  const [calendarId, setCalendarId] = useState(writable.find((c) => c.primary)?.id ?? writable[0]?.id ?? "");
  const [location, setLocation] = useState("");
  const [meet, setMeet] = useState(false);
  const [guests, setGuests] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Beginn verschieben verschiebt das Ende mit, die Dauer bleibt
  function changeStart(v: string) {
    if (!v) return setStart(v);
    const duration = Math.max(15, toMin(end) - toMin(start));
    setStart(v);
    setEnd(hhmm(Math.min(toMin(v) + duration, 23 * 60 + 59)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = isOnline()
      ? await createCalendarEvent({ calendarId, title, date, start, end, allDay, location, notes, meet, guests }).catch(() => ({ ok: false as const, error: CAL_OFFLINE }))
      : { ok: false as const, error: CAL_OFFLINE };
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
      <form className="os-dialog" role="dialog" aria-modal="true" aria-label="Neuer Termin" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <label htmlFor="ev-new-title" className="sr-only">Titel</label>
        <input
          id="ev-new-title"
          ref={titleRef}
          className="os-title-input"
          style={{ fontSize: 22 }}
          placeholder="Titel des Termins"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          maxLength={300}
        />
        <div className="os-form-grid">
          <label htmlFor="ev-new-date">Tag</label>
          <input id="ev-new-date" type="date" className="os-text-input" value={date} onChange={(e) => setDate(e.target.value)} required />

          <span className="os-form-label">Zeit</span>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            {!allDay && (
              <>
                <label htmlFor="ev-new-start" className="sr-only">Beginn</label>
                <input id="ev-new-start" type="time" className="os-text-input" style={{ width: 112 }} value={start} onChange={(e) => changeStart(e.target.value)} required />
                <span className="os-card-meta">bis</span>
                <label htmlFor="ev-new-end" className="sr-only">Ende</label>
                <input id="ev-new-end" type="time" className="os-text-input" style={{ width: 112 }} value={end} onChange={(e) => setEnd(e.target.value)} required />
              </>
            )}
            <label className="os-check-row" style={{ minHeight: 40 }}>
              <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
              ganztägig
            </label>
          </div>

          <label htmlFor="ev-new-cal">Kalender</label>
          <select id="ev-new-cal" className="os-select" value={calendarId} onChange={(e) => setCalendarId(e.target.value)}>
            {writable.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <label htmlFor="ev-new-loc">Ort</label>
          <input id="ev-new-loc" className="os-text-input" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="optional" maxLength={500} />

          <span className="os-form-label">Video</span>
          <label className="os-check-row" style={{ minHeight: 40 }}>
            <input type="checkbox" checked={meet} onChange={(e) => setMeet(e.target.checked)} />
            Google-Meet-Link anlegen
          </label>

          <label htmlFor="ev-new-guests">Gäste</label>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <input
              id="ev-new-guests"
              className="os-text-input"
              value={guests}
              onChange={(e) => setGuests(e.target.value)}
              placeholder="E-Mail-Adressen, mit Komma getrennt"
              autoComplete="off"
            />
            {guests.trim() && <span className="os-card-meta">Die Einladungen gehen beim Anlegen sofort raus.</span>}
          </div>

          <label htmlFor="ev-new-notes">Notiz</label>
          <textarea id="ev-new-notes" className="os-notes" style={{ minHeight: 80 }} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} />
        </div>
        {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
        <div className="os-dialog-row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="os-btn is-ghost" onClick={onClose}>Abbrechen</button>
          <button type="submit" className="os-btn" disabled={busy || !calendarId}>
            {busy ? "Wird angelegt …" : "Termin anlegen"}
          </button>
        </div>
      </form>
    </div>
  );
}
