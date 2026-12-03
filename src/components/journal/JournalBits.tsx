"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteCheckin, deleteThoughtAction, saveJournalSettings, updateAreaAction } from "@/app/(app)/journal-actions";
import { AAD_THOUGHT, type JournalArea } from "@/lib/journal-shared";
import { sealJson } from "@/lib/notiz-schloss";
import { addThoughtOffline, isQueued } from "@/lib/offline/actions";
import { AreaIcon } from "./icons";

// Gedanke zwischendurch notieren. Wird hier verschlüsselt, Claude liest ihn nie.
export function ThoughtForm() {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="jr-thought-form"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          let cipher: string;
          try {
            cipher = await sealJson(AAD_THOUGHT, { body: body.trim() });
          } catch {
            setMsg("Gesperrt. Öffne das Journal erneut.");
            return;
          }
          const r = await addThoughtOffline(cipher);
          if (!r.ok) {
            setMsg(r.error);
            return;
          }
          setBody("");
          setMsg(isQueued(r) ? "Auf dem Gerät gespeichert, wird abgeglichen." : "Gespeichert.");
          if (!isQueued(r)) router.refresh();
        });
      }}
    >
      <textarea className="os-notes" rows={3} style={{ minHeight: 90 }} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Was geht dir durch den Kopf?" />
      <div className="jr-thought-foot">
        <span className="os-card-meta">Nur für dich, verschlüsselt auf deinem Gerät.</span>
        <span className="jr-nav-right">
          <span className="os-saved" role="status">{msg}</span>
          <button type="submit" className="os-btn" disabled={pending || !body.trim()}>Notieren</button>
        </span>
      </div>
    </form>
  );
}

export function DeleteButton({ what, day, thought }: { what: string; day?: string; thought?: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="jr-mini os-danger"
      disabled={pending}
      onClick={() => {
        if (!window.confirm(`${what} endgültig löschen?`)) return;
        start(async () => {
          if (day) await deleteCheckin(day);
          else if (thought) await deleteThoughtAction(thought);
          router.refresh();
        });
      }}
    >
      Löschen
    </button>
  );
}

export function JournalSettings({ prefs }: { prefs: { pushCheckin: boolean } }) {
  const [p, setP] = useState(prefs);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
      <label className="os-check-row">
        <input
          type="checkbox"
          checked={p.pushCheckin}
          onChange={async (e) => {
            const next = { pushCheckin: e.target.checked };
            setP(next);
            const r = await saveJournalSettings(next);
            setMsg(r.ok ? "Gespeichert" : r.error);
          }}
        />
        Der Morgen-Push öffnet den Check-in, solange er für heute noch fehlt
      </label>
      <span className="os-saved" role="status">{msg}</span>
    </div>
  );
}

// Bereiche verwalten: umbenennen, ausblenden (alte Einträge behalten den Namen)
export function AreaSettings({ areas }: { areas: JournalArea[] }) {
  const router = useRouter();
  const [list, setList] = useState(areas);
  const [error, setError] = useState<string | null>(null);

  async function save(id: number, patch: Parameters<typeof updateAreaAction>[1]) {
    setList(list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    const r = await updateAreaAction(id, patch);
    setError(r.ok ? null : r.error);
    if (!r.ok) router.refresh();
  }

  return (
    <div className="jr-area-settings">
      {error && <span className="os-error" role="alert">{error}</span>}
      <ul className="os-list" style={{ gap: 8 }}>
        {list.map((a) => (
          <li key={a.id} className={`jr-area-row${a.hidden ? " is-hidden" : ""}`}>
            <span className="jr-area-icon is-small" data-color={a.color ?? "grau"}><AreaIcon name={a.icon} size={16} /></span>
            <input
              className="os-text-input jr-area-row-name"
              defaultValue={a.name}
              maxLength={40}
              aria-label="Name"
              onBlur={(e) => e.target.value.trim() && e.target.value !== a.name && save(a.id, { name: e.target.value })}
            />
            <button type="button" className="jr-mini" onClick={() => save(a.id, { hidden: !a.hidden })}>
              {a.hidden ? "Einblenden" : "Ausblenden"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Text aus dem Journal in die Zwischenablage (am Handy ist sonst nichts markierbar)
export function CopyButton({ text, label = "Kopieren", title, className = "jr-mini jr-copy" }: { text: string; label?: string; title?: string; className?: string }) {
  const [state, setState] = useState<"" | "ok" | "fehler">("");
  return (
    <button
      type="button"
      className={className}
      title={title ?? label}
      aria-label={title ?? label}
      onClick={async () => {
        let ok = false;
        try {
          await navigator.clipboard.writeText(text);
          ok = true;
        } catch {
          ok = false;
        }
        setState(ok ? "ok" : "fehler");
        setTimeout(() => setState(""), 1600);
      }}
    >
      {state === "ok" ? "Kopiert" : state === "fehler" ? "Ging nicht" : label}
    </button>
  );
}
