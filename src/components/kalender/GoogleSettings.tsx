"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { disconnectGoogleAction, saveGoogleClientAction, setCalendarShown } from "@/app/(app)/kalender-actions";
import type { CalendarInfo } from "@/lib/types";
import { PROFIL } from "@/profil";

type Props = {
  clientId: string | null;
  email: string | null;
  calendars: CalendarInfo[] | null;
  problem: string | null;
  redirectUri: string;
  notice: { kind: "ok" | "info" | "error"; text: string } | null;
};

// Einstellungen für Google Kalender: Zugang eintragen, verbinden, Kalender auswählen, trennen
export function GoogleSettings(p: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(!p.clientId);
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  function run(fn: () => Promise<void>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        await fn();
        after?.();
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Das hat nicht geklappt.");
      }
    });
  }

  const own = p.calendars?.filter((c) => !c.person) ?? [];
  const persons = p.calendars?.filter((c) => c.person) ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {p.notice && (
        <p className={p.notice.kind === "error" ? "os-error" : "os-card-meta"} role={p.notice.kind === "error" ? "alert" : "status"} style={{ margin: 0 }}>
          {p.notice.text}
        </p>
      )}

      {p.email ? (
        <>
          <div className="os-list-item">
            <span className="os-dot is-live" aria-hidden="true" />
            <span className="grow">Verbunden mit {p.email}</span>
            {confirm ? (
              <>
                <button type="button" className="os-next-btn os-danger" disabled={pending} onClick={() => run(disconnectGoogleAction, () => setConfirm(false))}>Trennen</button>
                <button type="button" className="os-next-btn" onClick={() => setConfirm(false)}>Nein</button>
              </>
            ) : (
              <button type="button" className="os-next-btn" onClick={() => setConfirm(true)}>Trennen</button>
            )}
          </div>
          {p.problem && (
            <div className="os-stand-box">
              <span className="os-error">{p.problem}</span>
              <a className="os-btn" style={{ alignSelf: "flex-start", textDecoration: "none" }} href="/api/google/connect">Neu verbinden</a>
            </div>
          )}
          {own.length > 0 && (
            <>
              <h3 className="os-section-title">Diese Kalender zeige ich an</h3>
              <ul className="os-list">
                {own.map((c) => (
                  <li key={c.id}>
                    <label className="os-list-item" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={c.shown}
                        disabled={pending}
                        onChange={(e) => run(() => setCalendarShown(c.id, e.target.checked))}
                        style={{ width: 18, height: 18, accentColor: "var(--ink)" }}
                      />
                      <span className="os-dot-c" style={{ "--c": c.color } as React.CSSProperties} />
                      <span className="grow">{c.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
          {persons.length > 0 && (
            <p className="os-card-meta" style={{ margin: 0 }}>
              Kalender von {persons.map((c) => c.name).join(", ")} blendest du im Kalender per Klick ein.
            </p>
          )}
        </>
      ) : editing ? (
        <form
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveGoogleClientAction(clientId, secret), () => {
              setSecret("");
              setEditing(false);
            });
          }}
        >
          <ol className="os-steps">
            <li>
              In der <a href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" target="_blank" rel="noreferrer">Google Cloud</a> das
              ein Projekt wählen (oder neu anlegen) und die Google Calendar API aktivieren.
            </li>
            <li>
              Unter <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">Clients</a> einen neuen OAuth-Client anlegen:
              Typ <strong>Webanwendung</strong>, Name „{PROFIL.os}“, autorisierte Weiterleitungs-URI:
              <code className="os-code">{p.redirectUri}</code>
            </li>
            <li>Client-ID und Clientschlüssel direkt nach dem Anlegen hier einfügen. Google zeigt den Schlüssel nur einmal.</li>
          </ol>
          <div className="os-field">
            <label htmlFor="g-client-id">Client-ID</label>
            <input id="g-client-id" className="os-text-input" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="….apps.googleusercontent.com" autoComplete="off" required />
          </div>
          <div className="os-field">
            <label htmlFor="g-secret">Clientschlüssel</label>
            <input id="g-secret" type="password" className="os-text-input" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" required />
          </div>
          <div className="os-dialog-row">
            <button type="submit" className="os-btn" disabled={pending}>Speichern</button>
            {p.clientId && (
              <button type="button" className="os-btn is-ghost" onClick={() => setEditing(false)}>Abbrechen</button>
            )}
          </div>
          <p className="os-card-meta" style={{ margin: 0 }}>Beides liegt danach verschlüsselt in deiner Datenbank, nicht im Code.</p>
        </form>
      ) : (
        <>
          <p className="os-card-meta" style={{ margin: 0 }}>
            Zugang ist eingetragen. Jetzt einmal mit deinem Google-Konto anmelden und den Kalender freigeben.
          </p>
          <div className="os-dialog-row">
            <a className="os-btn" style={{ textDecoration: "none" }} href="/api/google/connect">Mit Google verbinden</a>
            <button type="button" className="os-btn is-ghost" onClick={() => setEditing(true)}>Zugang ändern</button>
          </div>
        </>
      )}
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}
