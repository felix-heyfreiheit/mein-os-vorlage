"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { TZ } from "@/lib/format";
import { aadReflection, type ReflectionContent } from "@/lib/journal-shared";
import { currentKey, sealJson } from "@/lib/notiz-schloss";
import { finishReflectionOffline, isQueued, saveReflectionOffline } from "@/lib/offline/actions";
import { QUESTIONS, type ReflectionTextKey } from "@/lib/reflexion-shared";

// Wochenreflexion im Tresor des Journals (seit 29.11.2026): Note der Woche, deine festen Fragen, Claudes eine Frage
// und drei Prioritäten. Speichert nach 0,8 s von selbst, immer die ganze Reflexion verschlüsselt (offline über die Warteschlange).
// Claude liest davon nichts, auch nicht in der Folgewoche.

export type ReflectionMemory = { day: string; label: string; dankbar: string; freude: string };
type Draft = { schwerpunkt: string; punkte: { titel: string; warum: string }[] } | null;

type Props = {
  week: string;
  content: ReflectionContent;
  doneAt: string | null;
  claudeQuestion: string | null;
  draft: Draft;
  memories: ReflectionMemory[];
  previous: { anders: string; prioritaeten: string[] } | null; // was du dir letzte Woche vorgenommen hast
};

type Status = "" | "saving" | "saved" | "queued" | { error: string };

function statusText(s: Status): string {
  if (s === "saving") return "Speichert …";
  if (s === "saved") return "Gespeichert";
  if (s === "queued") return "Offline gespeichert, wird abgeglichen";
  if (typeof s === "object") return s.error;
  return "";
}

export function WeekReflection({ week, content, doneAt: initialDone, claudeQuestion, draft, memories, previous }: Props) {
  const router = useRouter();
  const [r, setR] = useState(content);
  const [doneAt, setDoneAt] = useState(initialDone);
  const [status, setStatus] = useState<Status>("");
  const [finishing, setFinishing] = useState(false);
  const latest = useRef(content);
  const dirty = useRef(false);
  const timer = useRef<number | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  // Schlüssel beim Öffnen merken: sperrt der Tresor, geht das letzte Speichern trotzdem noch
  const key = useRef(currentKey());

  // Speichern immer nacheinander, damit ein älterer Stand nie einen neueren überschreibt
  async function save(): Promise<boolean> {
    if (!dirty.current) return true;
    dirty.current = false;
    setStatus("saving");
    try {
      const cipher = await sealJson(aadReflection(week), latest.current, key.current);
      const res = await saveReflectionOffline(week, cipher);
      if (!res.ok) {
        dirty.current = true;
        setStatus({ error: res.error });
        return false;
      }
      setStatus(isQueued(res) ? "queued" : "saved");
      return true;
    } catch {
      dirty.current = true;
      setStatus({ error: "Speichern fehlgeschlagen, versuch es gleich noch einmal." });
      return false;
    }
  }

  function flush(): Promise<boolean> {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const p = chain.current.then(save);
    chain.current = p.catch(() => {});
    return p;
  }

  function update(next: ReflectionContent, now = false) {
    latest.current = next;
    dirty.current = true;
    setR(next);
    if (timer.current) window.clearTimeout(timer.current);
    if (now) void flush();
    else timer.current = window.setTimeout(() => void flush(), 800);
  }

  // Beim Verlassen oder Wechsel in den Hintergrund nichts liegen lassen
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flushRef.current();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      void flushRef.current();
    };
  }, []);

  const setText = (k: ReflectionTextKey, v: string) => update({ ...latest.current, answers: { ...latest.current.answers, [k]: v } });

  function setPrio(i: number, v: string) {
    const next = [...latest.current.answers.prioritaeten];
    next[i] = v;
    update({ ...latest.current, answers: { ...latest.current.answers, prioritaeten: next } });
  }

  function takeDraft() {
    if (!draft) return;
    const cur = latest.current.answers.prioritaeten;
    const have = cur.map((x) => x.trim().toLowerCase());
    const add = draft.punkte.map((p) => p.titel).filter((t) => !have.includes(t.trim().toLowerCase()));
    update({ ...latest.current, answers: { ...latest.current.answers, prioritaeten: cur.map((x) => (x.trim() ? x : add.shift() ?? "")) } }, true);
  }

  async function finish(done: boolean) {
    setFinishing(true);
    const saved = await flush();
    if (!saved) return setFinishing(false);
    const res = await finishReflectionOffline(week, done);
    setFinishing(false);
    if (!res.ok) return setStatus({ error: res.error });
    setDoneAt(done ? new Date().toISOString() : null);
    if (!isQueued(res)) router.refresh();
  }

  const msg = statusText(status);
  const emptyPrio = r.answers.prioritaeten.some((x) => !x.trim());
  const doneLabel = doneAt
    ? new Intl.DateTimeFormat("de-DE", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(doneAt))
    : null;
  const prevPrios = previous?.prioritaeten.filter((p) => p.trim()) ?? [];

  return (
    <>
      {previous && (previous.anders.trim() || prevPrios.length > 0) && (
        <section className="os-card" aria-labelledby="rf-prev">
          <h2 id="rf-prev" className="os-card-title">Was du dir letzte Woche vorgenommen hast</h2>
          {previous.anders.trim() && (
            <p className="jr-text os-selectable" style={{ margin: 0 }}>
              <span className="os-card-meta">Anders machen: </span>
              {previous.anders}
            </p>
          )}
          {prevPrios.length > 0 && (
            <ol className="rf-prev-list">
              {prevPrios.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ol>
          )}
        </section>
      )}

      <section className="os-card rf-card" aria-labelledby="rf-title">
        <div className="os-card-head">
          <h2 id="rf-title" className="os-card-title">Deine Reflexion</h2>
          <span className="os-saved" role="status">{msg}</span>
        </div>

        <div className="rf-q" role="radiogroup" aria-labelledby="rf-rating">
          <span id="rf-rating" className="rf-q-title">Wie war deine Woche insgesamt?</span>
          <div className="jr-energy rf-rating">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={r.rating === n}
                className="jr-energy-btn"
                data-level={n}
                onClick={() => update({ ...latest.current, rating: n }, true)}
              >
                {n}
              </button>
            ))}
            <span className="jr-energy-scale">
              <span>zäh</span>
              <span>überragend</span>
            </span>
          </div>
        </div>

        {QUESTIONS.map((q) => (
          <div key={q.key} className="rf-q">
            <label htmlFor={`rf-${q.key}`} className="rf-q-title">{q.title}</label>
            <p className="rf-q-hint">{q.hint}</p>
            {q.key === "highlights" && memories.length > 0 && <Memories list={memories} />}
            <textarea
              id={`rf-${q.key}`}
              className="os-notes rf-text"
              value={r.answers[q.key]}
              onChange={(e) => setText(q.key, e.target.value)}
              onBlur={() => void flush()}
            />
          </div>
        ))}

        {claudeQuestion && (
          <div className="rf-q rf-claude">
            <span className="rf-q-kicker">Frage aus Claudes Rückblick</span>
            <label htmlFor="rf-claude" className="rf-q-title">{claudeQuestion}</label>
            <p className="rf-q-hint">Freiwillig. Deine Antwort bleibt bei dir, Claude liest sie nicht.</p>
            <textarea
              id="rf-claude"
              className="os-notes rf-text"
              value={r.answers.claude}
              onChange={(e) => setText("claude", e.target.value)}
              onBlur={() => void flush()}
            />
          </div>
        )}
      </section>

      <div className="os-row">
        <section className="os-card" style={{ flex: "3 1 420px" }} aria-labelledby="rf-prio">
          <div className="os-card-head">
            <h2 id="rf-prio" className="os-card-title">Deine drei Prioritäten für nächste Woche</h2>
          </div>
          <p className="rf-q-hint">Was muss passieren, damit die nächste Woche gut war? Nächsten Sonntag stehen sie oben wieder.</p>
          <ol className="rf-prios">
            {r.answers.prioritaeten.map((p, i) => (
              <li key={i} className="rf-prio">
                <span className="rf-prio-num" aria-hidden="true">{i + 1}</span>
                <input
                  className="os-text-input"
                  aria-label={`Priorität ${i + 1}`}
                  value={p}
                  maxLength={200}
                  onChange={(e) => setPrio(i, e.target.value)}
                  onBlur={() => void flush()}
                />
              </li>
            ))}
          </ol>
          {draft && emptyPrio && draft.punkte.length > 0 && (
            <div>
              <button type="button" className="jr-mini" onClick={takeDraft}>Aus Claudes Entwurf übernehmen</button>
            </div>
          )}
          <div className="rf-foot">
            {doneAt ? (
              <>
                <span className="rf-done">Abgeschlossen {doneLabel}</span>
                <button type="button" className="jr-mini" disabled={finishing} onClick={() => void finish(false)}>Wieder öffnen</button>
              </>
            ) : (
              <button type="button" className="os-btn" disabled={finishing} onClick={() => void finish(true)}>
                {finishing ? "Speichert …" : "Reflexion abschließen"}
              </button>
            )}
            <span className="os-saved" role="status">{msg}</span>
          </div>
        </section>

        {draft && (
          <section className="os-card" style={{ flex: "2 1 320px" }} aria-labelledby="rb-next">
            <div className="os-card-head">
              <h2 id="rb-next" className="os-card-title">Claudes Entwurf</h2>
              <span className="os-card-meta">aus Board und Kalender</span>
            </div>
            <p style={{ margin: 0, fontWeight: 500 }}>{draft.schwerpunkt}</p>
            <ul className="os-list" style={{ gap: 12 }}>
              {draft.punkte.map((p, i) => (
                <li key={i} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span>{p.titel}</span>
                  <span className="os-card-meta">{p.warum}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}

// Erinnerung für die Highlights: was du morgens im Check-in geschrieben hast
function Memories({ list }: { list: ReflectionMemory[] }) {
  return (
    <details className="rf-memo">
      <summary>Aus deinen Check-ins dieser Woche ({list.length})</summary>
      <ul className="rf-memo-list">
        {list.map((m) => (
          <li key={m.day}>
            <span className="rf-memo-day">{m.label}</span>
            <span className="rf-memo-text">
              {m.dankbar && (
                <span>
                  <span className="os-card-meta">Dankbar für </span>
                  {m.dankbar}
                </span>
              )}
              {m.freude && (
                <span>
                  <span className="os-card-meta">Gefreut auf </span>
                  {m.freude}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
