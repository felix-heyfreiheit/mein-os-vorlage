"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { braindumpAction } from "@/app/(app)/claude-actions";
import type { BraindumpResult } from "@/lib/braindump";

// Braindump von überall: schwebender Knopf unten rechts oder Cmd+D (Strg+D).
export function Braindump() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BraindumpResult | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        setOpen(true);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open]);

  // Kurzbefehl der App („Braindump“): /?braindump=1 öffnet direkt das Fenster
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("braindump") === "1") {
      url.searchParams.delete("braindump");
      window.history.replaceState(null, "", url.pathname + url.search);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOpen(true);
    }
  }, []);

  function close() {
    setOpen(false);
    if (result) {
      setResult(null);
      setText("");
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    const r = await braindumpAction(text);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setResult(r.data ?? null);
    router.refresh();
  }

  return (
    <>
      <button type="button" className="os-fab" onClick={() => setOpen(true)} aria-label="Braindump (Cmd+D)" title="Braindump (Cmd+D)">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3a6 6 0 0 0-3.6 10.8c.4.3.6.8.6 1.3V17h6v-1.9c0-.5.2-1 .6-1.3A6 6 0 0 0 12 3ZM9.5 21h5" />
        </svg>
      </button>

      {open && (
        <div className="os-dialog-wrap" onClick={close}>
          <div className="os-dialog os-braindump" role="dialog" aria-modal="true" aria-labelledby="bd-title" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <h2 id="bd-title" style={{ margin: 0, fontSize: 20, letterSpacing: "-0.02em", flex: 1 }}>Braindump</h2>
              <span className="os-card-meta">Cmd+D</span>
              <button type="button" className="os-mini-btn" aria-label="Schließen" onClick={close}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </div>

            {result ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <p style={{ margin: 0, fontSize: 15 }}>{result.reply}</p>
                {result.created.length > 0 && (
                  <div className="os-bd-group">
                    <span className="os-bd-label" data-color="blau">Neue Aufgaben</span>
                    {result.created.map((t) => (
                      <Link key={t.id} href={`/tasks?task=${t.id}`} className="os-bd-item" onClick={close}>{t.title}</Link>
                    ))}
                  </div>
                )}
                {result.done.length > 0 && (
                  <div className="os-bd-group">
                    <span className="os-bd-label" data-color="gruen">Abgehakt</span>
                    {result.done.map((t) => <span key={t.id} className="os-bd-item is-done">{t.title}</span>)}
                  </div>
                )}
                {result.notes.length > 0 && (
                  <div className="os-bd-group">
                    <span className="os-bd-label" data-color="meer">Notizen fürs Vault</span>
                    {result.notes.map((n) => <span key={n.id} className="os-bd-item">{n.title}</span>)}
                    <span className="os-card-meta">Landen beim nächsten Abgleich vom Mac in „01 Inbox“.</span>
                  </div>
                )}
                <div className="os-dialog-row" style={{ justifyContent: "flex-end" }}>
                  <button type="button" className="os-btn is-ghost" onClick={() => { setResult(null); setText(""); ref.current?.focus(); }}>
                    Noch einer
                  </button>
                  <button type="button" className="os-btn" onClick={close}>Fertig</button>
                </div>
              </div>
            ) : (
              <>
                <label htmlFor="bd-text" className="sr-only">Was geht dir durch den Kopf?</label>
                <textarea
                  id="bd-text"
                  ref={ref}
                  className="os-notes"
                  style={{ minHeight: 180 }}
                  placeholder="Was geht dir durch den Kopf? Aufgaben, Erledigtes, Ideen, alles durcheinander. Claude sortiert."
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim() && !busy) submit();
                  }}
                  maxLength={20000}
                />
                {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
                <div className="os-dialog-row" style={{ alignItems: "center" }}>
                  <span className="os-card-meta" style={{ flex: 1 }}>Cmd+Enter zum Einsortieren</span>
                  <button type="button" className="os-btn" disabled={busy || !text.trim()} onClick={submit}>
                    {busy ? "Claude sortiert …" : "Einsortieren"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
