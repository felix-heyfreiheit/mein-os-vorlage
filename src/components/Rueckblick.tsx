"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveReviewSettings, writeReviewNow } from "@/app/(app)/rueckblick-actions";
import type { ReviewPrefs } from "@/lib/rueckblick";

// Knopf „Jetzt schreiben“ oder „Neu schreiben“. Claude braucht dafür etwa eine halbe Minute.
export function WriteReviewButton({ week, label, ghost }: { week: string; label: string; ghost?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <button
        type="button"
        className={`os-btn${ghost ? " is-ghost" : ""}`}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await writeReviewNow(week);
            if (!r.ok) setError(r.error);
            router.refresh();
          })
        }
      >
        {pending ? "Claude schreibt …" : label}
      </button>
      {error && <span className="os-error" role="alert">{error}</span>}
    </span>
  );
}

export function ReviewSettings({ prefs }: { prefs: ReviewPrefs }) {
  const router = useRouter();
  const [p, setP] = useState(prefs);
  const [msg, setMsg] = useState<string | null>(null);

  async function save(next: ReviewPrefs) {
    setP(next);
    const r = await saveReviewSettings(next);
    setMsg(r.ok ? "Gespeichert" : r.error);
    router.refresh();
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
      <label className="os-check-row">
        <input type="checkbox" checked={p.on} onChange={(e) => save({ ...p, on: e.target.checked })} />
        Jeden Sonntag automatisch schreiben, um
      </label>
      <input
        type="time"
        aria-label="Uhrzeit Wochenrückblick"
        className="os-text-input"
        style={{ width: 120 }}
        value={p.time}
        onChange={(e) => setP({ ...p, time: e.target.value })}
        onBlur={() => save(p)}
      />
      <span className="os-saved" role="status">{msg}</span>
    </div>
  );
}
