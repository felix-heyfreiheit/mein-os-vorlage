"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { removeClaudeKeyAction, saveClaudeKeyAction } from "@/app/(app)/claude-actions";
import { PROFIL } from "@/profil";

// API-Schlüssel für Claude im OS (Braindump, Journal, Notizen, Rückblick). Liegt verschlüsselt in der Datenbank.
export function ClaudeSettings({ hint }: { hint: string | null }) {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {hint ? (
        <div className="os-list-item">
          <span className="os-dot is-live" aria-hidden="true" />
          <span className="grow">Eingerichtet, Schlüssel endet auf {hint}</span>
          {confirm ? (
            <>
              <button type="button" className="os-next-btn os-danger" onClick={() => start(async () => { await removeClaudeKeyAction(); setConfirm(false); router.refresh(); })}>Entfernen</button>
              <button type="button" className="os-next-btn" onClick={() => setConfirm(false)}>Nein</button>
            </>
          ) : (
            <button type="button" className="os-next-btn" onClick={() => setConfirm(true)}>Entfernen</button>
          )}
        </div>
      ) : (
        <ol className="os-steps">
          <li>
            In der <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Claude Console</a> einen API-Schlüssel anlegen, Name „{PROFIL.os}“.
          </li>
          <li>
            Unter <a href="https://platform.claude.com/settings/limits" target="_blank" rel="noreferrer">Limits</a> ein Monatslimit setzen, zum Beispiel 50 €.
          </li>
          <li>Den Schlüssel hier einfügen. Er beginnt mit sk-ant- und wird nur einmal angezeigt.</li>
        </ol>
      )}
      <form
        style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await saveClaudeKeyAction(key);
            if (!r.ok) return setError(r.error);
            setKey("");
            router.refresh();
          });
        }}
      >
        <label htmlFor="claude-key" className="sr-only">API-Schlüssel</label>
        <input id="claude-key" type="password" className="os-text-input" style={{ flex: "1 1 240px" }} value={key} onChange={(e) => setKey(e.target.value)} placeholder={hint ? "Neuen Schlüssel einfügen" : "sk-ant-…"} autoComplete="off" />
        <button type="submit" className="os-btn" disabled={pending || !key.trim()}>Speichern</button>
      </form>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <p className="os-card-meta" style={{ margin: 0 }}>Modell: Claude Opus 5.5. Abgerechnet wird über die Claude Console, nicht über dein Max-Abo.</p>
    </div>
  );
}
