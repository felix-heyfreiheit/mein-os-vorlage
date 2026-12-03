"use client";

import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useRouter } from "next/navigation";
import { useState } from "react";

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Etwas ist schiefgelaufen.");
  return data;
}

function friendly(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === "NotAllowedError") return "Abgebrochen oder Zeit abgelaufen. Versuch es noch einmal.";
    if (err.name === "InvalidStateError") return "Dieses Gerät ist schon eingerichtet. Melde dich einfach an.";
    return err.message;
  }
  return "Etwas ist schiefgelaufen.";
}

export function LoginButton({ next = "/" }: { next?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function login() {
    setBusy(true);
    setError(null);
    try {
      const optionsJSON = await postJson("/api/auth/login/options", {});
      const response = await startAuthentication({ optionsJSON });
      await postJson("/api/auth/login/verify", { response });
      // Weiter zu einer Schnittstelle (z. B. Anmeldung der Mac-App): echter Seitenaufruf statt App-Navigation
      if (next.startsWith("/api/")) return window.location.assign(next);
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError(friendly(err));
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <button type="button" className="os-btn" onClick={login} disabled={busy}>
        {busy ? "Warte auf Face ID …" : "Mit Face ID / Touch ID anmelden"}
      </button>
      {error && <p className="os-error" role="alert">{error}</p>}
    </div>
  );
}

// Neuen Passkey anlegen. Ohne Sitzung braucht es den Einrichtungscode.
export function RegisterForm({ needsCode, cta }: { needsCode: boolean; cta: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function register(e: React.FormEvent) {
    e.preventDefault();
    if (needsCode && !code.trim()) {
      setError("Bitte gib den Einrichtungscode ein.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const setupToken = needsCode ? code.trim() : undefined;
      const optionsJSON = await postJson("/api/auth/register/options", { setupToken });
      const response = await startRegistration({ optionsJSON });
      await postJson("/api/auth/register/verify", { response, setupToken, label: label.trim() });
      setDone(true);
      setCode("");
      router.replace(needsCode ? "/" : "/einstellungen");
      router.refresh();
    } catch (err) {
      setError(friendly(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={register} style={{ display: "flex", flexDirection: "column", gap: 12 }} noValidate>
      {needsCode && (
        <div className="os-field">
          <label htmlFor="setup-code">Einrichtungscode</label>
          <input
            id="setup-code"
            className="os-input"
            type="password"
            autoComplete="off"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setError(null);
            }}
          />
        </div>
      )}
      <div className="os-field">
        <label htmlFor="device-label">Name des Geräts (optional)</label>
        <input
          id="device-label"
          className="os-input"
          type="text"
          placeholder="z. B. MacBook oder iPhone"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      <button type="submit" className="os-btn" disabled={busy}>
        {busy ? "Warte auf Face ID …" : cta}
      </button>
      {error && <p className="os-error" role="alert">{error}</p>}
      {done && <p className="os-card-meta" role="status">Passkey angelegt.</p>}
    </form>
  );
}
