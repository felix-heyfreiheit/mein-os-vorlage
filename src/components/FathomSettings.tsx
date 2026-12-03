"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveFathomAction } from "@/app/(app)/notizen-actions";
import { PROFIL } from "@/profil";

type Props = {
  hint: string | null;
  allow: string[];
  block: string[];
  webhookUrl: string;
  state: { lastAt: string | null; lastResult: string | null; imported: number; skipped: number };
};

const fmt = (iso: string) => new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short", timeZone: PROFIL.zeitzone }).format(new Date(iso));

// Fathom schickt Meetings per Webhook. Ins OS kommt nur, was der Titel-Filter freigibt.
export function FathomSettings({ hint, allow, block, webhookUrl, state }: Props) {
  const router = useRouter();
  const [secret, setSecret] = useState("");
  const [allowText, setAllow] = useState(allow.join(", "));
  const [blockText, setBlock] = useState(block.join(", "));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  function save(extra: { removeSecret?: boolean } = {}) {
    setError(null);
    setSaved(false);
    start(async () => {
      const r = await saveFathomAction({ secret, allow: allowText, block: blockText, ...extra });
      if (!r.ok) return setError(r.error);
      setSecret("");
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {hint ? (
        <div className="os-list-item">
          <span className="os-dot is-live" aria-hidden="true" />
          <span className="grow">
            Verbunden, Secret endet auf {hint}
            {state.lastAt ? ` · zuletzt ${fmt(state.lastAt)} (${state.lastResult})` : " · noch kein Meeting empfangen"}
          </span>
          <button type="button" className="os-next-btn" disabled={pending} onClick={() => save({ removeSecret: true })}>Trennen</button>
        </div>
      ) : (
        <ol className="os-steps">
          <li>In Fathom unter Settings, API Access prüfen, ob dein Plan API-Zugang hat, und einen API-Schlüssel anlegen.</li>
          <li>
            Dort „Add Webhook“: Ziel <code>{webhookUrl}</code>, ausgelöst für deine eigenen Aufnahmen, mit Transkript, Zusammenfassung und Aufgaben.
          </li>
          <li>Das Webhook-Secret (beginnt mit whsec_) hier eintragen. Ohne Secret nimmt das OS nichts an.</li>
        </ol>
      )}
      {(state.imported > 0 || state.skipped > 0) && (
        <p className="os-card-meta" style={{ margin: 0 }}>{state.imported} übernommen, {state.skipped} vom Filter übersprungen (nicht gespeichert).</p>
      )}
      <form
        style={{ display: "flex", flexDirection: "column", gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="os-field">
          <label htmlFor="fathom-secret">Webhook-Secret</label>
          <input id="fathom-secret" type="password" className="os-text-input" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={hint ? "Neues Secret einfügen" : "whsec_…"} autoComplete="off" />
        </div>
        <div className="os-field">
          <label htmlFor="fathom-allow">Nur Meetings, deren Titel eins dieser Wörter enthält</label>
          <textarea id="fathom-allow" className="os-notes" style={{ minHeight: 60 }} value={allowText} onChange={(e) => setAllow(e.target.value)} placeholder="z. B. Weekly, Strategie, Team. Mit Komma trennen. * nimmt alle außer den gesperrten." />
        </div>
        <div className="os-field">
          <label htmlFor="fathom-block">Nie übernehmen (Teilnehmerdaten), auch wenn oben ein Wort passt</label>
          <textarea id="fathom-block" className="os-notes" style={{ minHeight: 60 }} value={blockText} onChange={(e) => setBlock(e.target.value)} />
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="submit" className="os-btn" disabled={pending}>Speichern</button>
          {saved && <span className="os-card-meta">Gespeichert.</span>}
        </div>
      </form>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <p className="os-card-meta" style={{ margin: 0 }}>
        Ist die Freigabeliste leer, kommt nichts ins OS. Übernommene Meetings landen im Ordner „Meetings“ mit dem Tag „Meeting Notes“. Ist Claude eingerichtet, schreibt es danach eine Zusammenfassung und schlägt Aufgaben vor.
      </p>
    </div>
  );
}
