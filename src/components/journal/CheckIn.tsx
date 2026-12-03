"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { aadEntry, cleanEntry, type EntryContent, type JournalArea, type VaultEntry } from "@/lib/journal-shared";
import { currentKey, sealJson } from "@/lib/notiz-schloss";
import type { LockConfig } from "@/lib/notiz-schloss-shared";
import { finishCheckinOffline, isQueued, saveCheckinOffline } from "@/lib/offline/actions";
import { pendingCheckin } from "@/lib/offline/queue";
import { AreaPicker } from "./AreaPicker";
import { CopyButton } from "./JournalBits";
import { AreaIcon } from "./icons";
import { JournalGate } from "./Tresor";
import { useOpened } from "./useOpened";

// Morgen-Check-in: eine Frage pro Bildschirm, jede Antwort wird sofort gespeichert.
// Die festen Fragen vom 10.11.2026. Am Handy wischt man zur nächsten (links) oder vorigen Frage (rechts).
// Seit 29.11.2026 im Tresor: der ganze Eintrag wird hier verschlüsselt, Claude liest nichts davon.

type TextKey = "gedanken" | "dankbar" | "freude" | "verantwortung";
type Step =
  | { kind: "energy"; title: string }
  | { kind: "text"; key: TextKey; title: string; hint: string }
  | { kind: "areas"; title: string };

const STEPS: Step[] = [
  { kind: "energy", title: "Wie ist dein Energielevel?" },
  { kind: "text", key: "gedanken", title: "Welche Gedanken sind gerade in deinem Kopf?", hint: "Alles, was raus will. Bleibt bei dir, Claude liest nicht mit." },
  { kind: "areas", title: "Worauf konzentrierst du dich heute besonders?" },
  { kind: "text", key: "dankbar", title: "Wofür bist du heute dankbar?", hint: "Eine Sache reicht. Je konkreter, desto besser." },
  { kind: "text", key: "freude", title: "Worauf freust du dich heute?", hint: "Auch Kleinigkeiten zählen." },
  { kind: "text", key: "verantwortung", title: "Wofür kannst du heute Verantwortung übernehmen?", hint: "Was liegt heute bei dir?" },
];
const DONE = STEPS.length;

// Ganzer Eintrag als reiner Text zum Kopieren (Nachricht, Notiz, Mail)
function entryPlain(day: string, d: Pick<EntryContent, "energy" | TextKey>, fokus: string[]): string {
  const parts = STEPS.flatMap((x) => (x.kind === "text" && d[x.key].trim() ? [`${x.title}\n${d[x.key].trim()}`] : []));
  if (!parts.length) return "";
  const head = [`Journal ${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`, d.energy ? `Energie ${d.energy}/10` : "", fokus.length ? `Fokus: ${fokus.join(", ")}` : ""].filter(Boolean).join("\n");
  return [head, ...parts].join("\n\n");
}

const IconLock = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="10" width="16" height="11" rx="2.5" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
  </svg>
);

type Props = {
  day: string;
  dayLabel: string;
  isToday: boolean;
  entry: VaultEntry | null;
  areas: JournalArea[];
  lockConfig: LockConfig | null;
  legacy: number;
  recent: VaultEntry[]; // letzte 90 Tage, für die häufigsten Bereiche oben
};

export function CheckIn(props: Props) {
  return (
    <JournalGate config={props.lockConfig} legacy={props.legacy}>
      <CheckInOpen {...props} />
    </JournalGate>
  );
}

// Entschlüsseln: offline gespeicherter Stand vor dem vom Server
function CheckInOpen(props: Props) {
  const local = useMemo(() => (typeof window === "undefined" ? { cipher: null, finished: false } : pendingCheckin(props.day)), [props.day]);
  const cipher = local.cipher ?? props.entry?.cipher ?? null;
  const sealed = useMemo(
    () => [
      ...(cipher ? [{ id: "e", aad: aadEntry(props.day), cipher }] : []),
      ...props.recent.filter((r) => r.cipher && r.day !== props.day).map((r) => ({ id: r.day, aad: aadEntry(r.day), cipher: r.cipher! })),
    ],
    [cipher, props.day, props.recent],
  );
  const opened = useOpened(sealed, cleanEntry);
  const areas = useMemo(() => {
    if (!opened) return props.areas;
    const uses = new Map<number, number>();
    for (const c of opened.values()) for (const id of c.fokus) uses.set(id, (uses.get(id) ?? 0) + 1);
    return props.areas.map((a) => ({ ...a, uses: uses.get(a.id) ?? 0 }));
  }, [opened, props.areas]);
  if (!opened) return <section className="os-card jr-flow" aria-busy="true"><p className="os-card-meta" style={{ margin: 0 }}>Öffnet …</p></section>;
  const content = opened?.get("e") ?? null;
  if (cipher && !content) return <section className="os-card jr-flow"><p className="os-error" style={{ margin: 0 }}>Dieser Eintrag lässt sich mit deinem Schlüssel nicht öffnen.</p></section>;
  const done = !!props.entry?.doneAt || local.finished;
  return <CheckInFlow key={cipher ?? "neu"} {...props} areas={areas} content={content} done={done} />;
}

function CheckInFlow({ day, dayLabel, isToday, content, done, areas: initialAreas }: Props & { content: EntryContent | null; done: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState(done ? DONE : 0);
  const [draft, setDraft] = useState<EntryContent>(content ?? { energy: null, fokus: [], gedanken: "", dankbar: "", freude: "", verantwortung: "" });
  const [areas, setAreas] = useState(initialAreas);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [waiting, setWaiting] = useState(false);
  // Schlüssel beim Öffnen merken: sperrt der Tresor mitten im Schreiben, geht das letzte Speichern trotzdem noch
  const key = useRef(currentKey());
  // Wischen am Handy: Finger folgt der Frage, ab 80 px (oder schnellem Wisch) blättert es weiter
  const swipe = useRef<{ x: number; y: number; t: number; lock: "h" | "v" | null } | null>(null);
  const [dragX, setDragX] = useState(0);
  const [enter, setEnter] = useState<"next" | "prev" | null>(null);

  // Immer der ganze Eintrag, verschlüsselt
  async function persist(): Promise<boolean> {
    let cipher: string;
    try {
      cipher = await sealJson(aadEntry(day), draft, key.current);
    } catch {
      setError("Gesperrt. Öffne das Journal erneut, deine Eingabe bleibt hier stehen.");
      return false;
    }
    const r = await saveCheckinOffline(day, cipher);
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    setError(null);
    return true;
  }

  function go(next: number) {
    start(async () => {
      if (step < DONE && !(await persist())) return;
      if (next < DONE) {
        setEnter(next > step ? "next" : "prev");
        setStep(next);
        (document.querySelector(".os-main") ?? window).scrollTo({ top: 0 });
        return;
      }
      const f = await finishCheckinOffline(day);
      if (!f.ok) {
        setError(f.error);
        return;
      }
      setStep(DONE);
      (document.querySelector(".os-main") ?? window).scrollTo({ top: 0 });
      if (isQueued(f)) return setWaiting(true);
      router.refresh();
    });
  }

  const s = STEPS[step];
  const head = (
    <div className="jr-head">
      <span className="os-card-meta">Check-in · {dayLabel}</span>
      <span className="jr-private is-on" title="Verschlüsselt auf deinem Gerät, Claude liest nicht mit">
        <IconLock />
        Nur für dich
      </span>
    </div>
  );

  if (step === DONE) {
    const chosen = draft.fokus.map((id) => areas.find((a) => a.id === id)).filter((a): a is JournalArea => !!a);
    const entryText = entryPlain(day, draft, chosen.map((a) => a.name));
    return (
      <section className="os-card jr-flow" aria-labelledby="jr-done">
        {head}
        <h1 id="jr-done" className="jr-q">{isToday ? "Danke. Guter Start in den Tag." : "Eintrag gespeichert."}</h1>
        <dl className="jr-summary">
          <div>
            <dt>Energie</dt>
            <dd>{draft.energy ? <span className="jr-energy-badge" data-level={draft.energy}>{draft.energy} / 10</span> : "nicht angegeben"}</dd>
          </div>
          {chosen.length > 0 && (
            <div>
              <dt>Fokus</dt>
              <dd className="jr-tags">
                {chosen.map((a) => (
                  <span key={a.id} className="jr-tag" data-color={a.color ?? "grau"}>
                    <AreaIcon name={a.icon} size={14} />
                    {a.name}
                  </span>
                ))}
              </dd>
            </div>
          )}
          {STEPS.filter((x): x is Extract<Step, { kind: "text" }> => x.kind === "text").map((x) =>
            draft[x.key] ? (
              <div key={x.key}>
                <dt className="jr-dt">
                  <span>{x.title}</span>
                  <CopyButton text={draft[x.key]} title={`${x.title} kopieren`} />
                </dt>
                <dd className="jr-text os-selectable">{draft[x.key]}</dd>
              </div>
            ) : null,
          )}
        </dl>

        {waiting && <p className="os-card-meta" style={{ margin: 0 }} role="status">Auf dem Gerät gespeichert, wird abgeglichen, sobald du wieder online bist.</p>}

        <div className="jr-nav">
          <span className="jr-nav-left">
            <button type="button" className="os-btn is-ghost" onClick={() => setStep(0)}>Bearbeiten</button>
            {entryText && <CopyButton text={entryText} label="Alles kopieren" title="Ganzen Eintrag kopieren" className="os-btn is-ghost" />}
          </span>
          <span className="jr-nav-right">
            <Link href="/journal" className="os-btn is-ghost">Zum Journal</Link>
            <Link href="/" className="os-btn">Zu Heute</Link>
          </span>
        </div>
      </section>
    );
  }

  const last = step === DONE - 1;

  function onTouchStart(ev: React.TouchEvent) {
    swipe.current = null;
    if (pending || ev.touches.length !== 1) return;
    const t = ev.touches[0];
    // linker Rand gehört der Zurück-Geste des Systems, markierter Text dem Markieren
    if (t.clientX < 24) return;
    if ((ev.target as HTMLElement).closest("input, [data-noswipe]")) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && (ev.target as HTMLElement).closest("textarea")) return;
    swipe.current = { x: t.clientX, y: t.clientY, t: Date.now(), lock: null };
  }

  function onTouchMove(ev: React.TouchEvent) {
    const sw = swipe.current;
    if (!sw) return;
    const t = ev.touches[0];
    const dx = t.clientX - sw.x;
    const dy = t.clientY - sw.y;
    if (!sw.lock) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      sw.lock = Math.abs(dx) > Math.abs(dy) * 1.3 ? "h" : "v";
    }
    if (sw.lock !== "h") return;
    // am Anfang und am Ende nur leicht nachgeben: Fertig bleibt ein bewusster Tipp
    const blocked = (dx < 0 && last) || (dx > 0 && step === 0);
    setDragX(dx * (blocked ? 0.15 : 0.5));
  }

  function onTouchEnd(ev: React.TouchEvent) {
    const sw = swipe.current;
    swipe.current = null;
    setDragX(0);
    if (!sw || sw.lock !== "h") return;
    const dx = ev.changedTouches[0].clientX - sw.x;
    const fast = Math.abs(dx) > 40 && Date.now() - sw.t < 300;
    if (Math.abs(dx) < 80 && !fast) return;
    if (dx < 0 && !last) go(step + 1);
    else if (dx > 0 && step > 0) go(step - 1);
  }

  return (
    <section
      className="os-card jr-flow"
      aria-labelledby="jr-frage"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={() => {
        swipe.current = null;
        setDragX(0);
      }}
    >
      {head}
      <div className="jr-steps" aria-label={`Frage ${step + 1} von ${STEPS.length}`}>
        {STEPS.map((_, i) => (
          <span key={i} className={i < step ? "is-done" : i === step ? "is-now" : ""} />
        ))}
      </div>
      <div
        key={step}
        className="jr-slide"
        data-enter={enter ?? undefined}
        style={{ transform: dragX ? `translateX(${dragX}px)` : undefined, transition: dragX ? "none" : undefined }}
      >
      <h1 id="jr-frage" className="jr-q">{s.title}</h1>

      {s.kind === "energy" && (
        <div className="jr-energy" role="radiogroup" aria-label="Energie von 1 bis 10">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={draft.energy === n}
              data-level={n}
              className="jr-energy-btn"
              onClick={() => setDraft({ ...draft, energy: n })}
            >
              {n}
            </button>
          ))}
          <span className="jr-energy-scale" aria-hidden="true">
            <span>leer</span>
            <span>voller Akku</span>
          </span>
        </div>
      )}

      {s.kind === "text" && (
        <label className="jr-answer">
          <span className="os-card-meta">{s.hint}</span>
          <textarea
            key={s.key}
            className="os-notes jr-textarea"
            rows={6}
            value={draft[s.key]}
            onChange={(ev) => setDraft({ ...draft, [s.key]: ev.target.value })}
            placeholder="Schreib einfach los."
          />
        </label>
      )}

      {s.kind === "areas" && (
        <AreaPicker
          areas={areas}
          selected={draft.fokus}
          onChange={(fokus) => setDraft({ ...draft, fokus })}
          onCreated={(a) => {
            setAreas([...areas, a]);
            setDraft((d) => ({ ...d, fokus: [...d.fokus, a.id] }));
          }}
        />
      )}
      </div>

      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}

      <div className="jr-nav">
        {step > 0 ? (
          <button type="button" className="os-btn is-ghost" disabled={pending} onClick={() => go(step - 1)}>Zurück</button>
        ) : (
          <Link href="/journal" className="os-btn is-ghost">Abbrechen</Link>
        )}
        <span className="jr-nav-right">
          <button type="button" className="os-btn" disabled={pending} onClick={() => go(step + 1)}>
            {pending ? "Speichert …" : last ? "Fertig" : "Weiter"}
          </button>
        </span>
      </div>
    </section>
  );
}
