"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { saveLockConfigAction } from "@/app/(app)/notizen-actions";
import type { LockConfig } from "@/lib/notiz-schloss-shared";
import {
  addPasskey,
  changePassword,
  createConfig,
  isUnlocked,
  passkeyError,
  passkeyPossible,
  subscribeLock,
  touchReady,
  unlockWithPasskey,
  unlockWithPassword,
} from "@/lib/notiz-schloss";

// Oberfläche für gesperrte Notizen: Schloss-Symbol, Sperrbildschirm und Dialoge (einrichten, entsperren, Passwort ändern)

export function useUnlocked(): boolean {
  return useSyncExternalStore(subscribeLock, isUnlocked, () => false);
}

export function LockIcon({ open = false, size = 18 }: { open?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
      {open ? <path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 6.8-1.2" /> : <path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />}
    </svg>
  );
}

const deviceLabel = () => {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  return /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Mac/.test(ua) ? "Mac" : "Gerät";
};

// Entsperren mit Touch ID oder Passwort. Inline im Editor (Sperrbildschirm), im Dialog vor dem ersten Sperren und im Journal.
export function UnlockForm({ config, onUnlocked, autoFocus, reason }: { config: LockConfig; onUnlocked: () => void; autoFocus?: boolean; reason?: string }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fails, setFails] = useState(0);
  const touch = touchReady(config);

  async function withTouch() {
    setBusy(true);
    setError(null);
    try {
      await unlockWithPasskey(config, reason);
      onUnlocked();
    } catch (err) {
      setError(passkeyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="os-lock-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!pw) return;
        setBusy(true);
        setError(null);
        const ok = await unlockWithPassword(config, pw);
        setBusy(false);
        if (ok) return onUnlocked();
        setFails((f) => f + 1);
        setPw("");
        setError("Falsches Passwort.");
      }}
    >
      {touch && (
        <button type="button" className="os-btn" disabled={busy} onClick={() => void withTouch()}>
          Mit Touch ID öffnen
        </button>
      )}
      <label className="sr-only" htmlFor="lock-pw">Passwort für Gesperrtes</label>
      <div className="os-lock-row">
        <input
          id="lock-pw"
          className="os-input"
          type="password"
          autoComplete="off"
          autoFocus={autoFocus && !touch}
          value={pw}
          placeholder="Passwort"
          onChange={(e) => setPw(e.target.value)}
        />
        <button type="submit" className="os-next-btn is-md" disabled={busy || !pw}>Öffnen</button>
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      {fails > 0 && config.hint && <p className="os-card-meta" style={{ margin: 0 }}>Hinweis: {config.hint}</p>}
    </form>
  );
}

export function LockedScreen({ config }: { config: LockConfig }) {
  return (
    <div className="os-lock-screen">
      <span className="os-lock-badge"><LockIcon size={28} /></span>
      <strong>Diese Notiz ist gesperrt</strong>
      <span className="os-card-meta">Öffne sie mit Touch ID oder deinem Notizen-Passwort.</span>
      {config ? <UnlockForm config={config} onUnlocked={() => {}} autoFocus /> : null}
    </div>
  );
}

type Mode = "einrichten" | "entsperren" | "passwort";

// Dialog. onDone bekommt die (neue) Konfiguration, sobald entsperrt bzw. gespeichert ist.
export function LockDialog({ mode, config, onDone, onClose, setupTitle, setupIntro }: {
  mode: Mode;
  config: LockConfig | null;
  onDone: (c: LockConfig) => void;
  onClose: () => void;
  setupTitle?: string;
  setupIntro?: ReactNode;
}) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [hint, setHint] = useState(mode === "passwort" ? config?.hint ?? "" : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<LockConfig | null>(null);

  const title = mode === "einrichten" ? setupTitle ?? "Gesperrte Notizen einrichten" : mode === "passwort" ? "Passwort ändern" : "Erst entsperren";

  async function save() {
    if (pw.length < 6) return setError("Mindestens 6 Zeichen.");
    if (pw !== pw2) return setError("Die Passwörter stimmen nicht überein.");
    setBusy(true);
    setError(null);
    try {
      const next = mode === "einrichten" ? await createConfig(pw, hint) : await changePassword(config!, pw, hint);
      const r = await saveLockConfigAction(next);
      if (!r.ok) throw new Error(r.error);
      if (mode === "einrichten" && passkeyPossible()) setSaved(next);
      else onDone(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nicht gespeichert");
    } finally {
      setBusy(false);
    }
  }

  async function touch(c: LockConfig) {
    setBusy(true);
    setError(null);
    try {
      const next = await addPasskey(c, deviceLabel());
      const r = await saveLockConfigAction(next);
      if (!r.ok) throw new Error(r.error);
      onDone(next);
    } catch (err) {
      setError(passkeyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="os-dialog-wrap" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="os-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="os-card-title">{saved ? "Auch mit Touch ID öffnen?" : title}</h2>
        {saved ? (
          <>
            <p className="os-card-meta" style={{ margin: 0 }}>
              Dann reicht dein Finger. Wähl im nächsten Fenster deinen Passkey für dieses OS. Das Passwort bleibt der Ersatz, falls Touch ID mal nicht geht.
            </p>
            {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
            <div className="os-dialog-row">
              <button type="button" className="os-btn" disabled={busy} onClick={() => void touch(saved)}>Touch ID verwenden</button>
              <button type="button" className="os-next-btn is-md" disabled={busy} onClick={() => onDone(saved)}>Nur Passwort</button>
            </div>
          </>
        ) : mode === "entsperren" && config ? (
          <>
            <p className="os-card-meta" style={{ margin: 0 }}>Zum Sperren brauchst du einmal Touch ID oder dein Notizen-Passwort.</p>
            <UnlockForm config={config} onUnlocked={() => onDone(config)} autoFocus />
            <div className="os-dialog-row">
              <button type="button" className="os-next-btn is-md" onClick={onClose}>Abbrechen</button>
            </div>
          </>
        ) : (
          <form
            style={{ display: "contents" }}
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {mode === "einrichten" && setupIntro}
            {mode === "einrichten" && !setupIntro && (
              <p className="os-card-meta" style={{ margin: 0 }}>
                Ein Passwort für alle gesperrten Notizen, wie bei Apple Notizen. Verschlüsselt wird auf deinem Gerät: Der Server, die Backups und Claude sehen
                nur Zeichensalat. <strong>Vergisst du das Passwort und Touch ID geht nicht mehr, sind die gesperrten Notizen weg.</strong> Niemand kann sie
                zurückholen.
              </p>
            )}
            <div className="os-form-grid">
              <label htmlFor="ld-pw">{mode === "passwort" ? "Neues Passwort" : "Passwort"}</label>
              <input id="ld-pw" className="os-input" type="password" autoComplete="new-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
              <label htmlFor="ld-pw2">Wiederholen</label>
              <input id="ld-pw2" className="os-input" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
              <label htmlFor="ld-hint">Hinweis</label>
              <input id="ld-hint" className="os-input" value={hint} maxLength={200} placeholder="Optional, erscheint nach einem Fehlversuch" onChange={(e) => setHint(e.target.value)} />
            </div>
            {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
            <div className="os-dialog-row">
              <button type="submit" className="os-btn" disabled={busy}>{busy ? "Einen Moment …" : mode === "passwort" ? "Ändern" : "Festlegen"}</button>
              <button type="button" className="os-next-btn is-md" disabled={busy} onClick={onClose}>Abbrechen</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// Touch ID nachträglich auf diesem Gerät hinzufügen (entsperrt)
export async function addTouchId(config: LockConfig): Promise<{ ok: true; config: LockConfig } | { ok: false; error: string }> {
  try {
    const next = await addPasskey(config, deviceLabel());
    const r = await saveLockConfigAction(next);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, config: next };
  } catch (err) {
    return { ok: false, error: passkeyError(err) };
  }
}
