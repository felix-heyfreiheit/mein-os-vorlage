"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  createObjectiveAction,
  deleteObjectiveAction,
  setObjectiveStateAction,
  updateObjectiveAction,
  type GoalForm,
  type ObjectiveForm,
} from "@/app/(app)/ziele-actions";
import { goalOffline, isQueued } from "@/lib/offline/actions";
import { overlayGoals, usePendingKey } from "@/lib/offline/overlays";
import { colorKey, colorStyle } from "@/lib/farben";
import { fmtDay } from "@/lib/format";
import type { Area } from "@/lib/types";
import {
  CONFIDENCE,
  daysLeft,
  fmtNum,
  GOAL_KINDS,
  GOAL_SOURCES,
  goalProgress,
  objectiveProgress,
  paceText,
  quarterLabel,
  quarterOf,
  startOf,
  type Goal,
  type Milestone,
  type Objective,
} from "@/lib/ziele-shared";

export type HabitOption = { id: number; title: string };

// KR-Aktionen laufen über die Warteschlange (ohne Netz gespeichert, später abgeglichen). Objectives brauchen Netz.
const addGoalEntryAction = goalOffline.addEntry;
const createGoalAction = goalOffline.create;
const deleteGoalAction = goalOffline.remove;
const deleteGoalEntryAction = goalOffline.deleteEntry;
const saveMilestonesAction = goalOffline.saveMilestones;
const setGoalDoneAction = goalOffline.setDone;
const undoWeekStepAction = goalOffline.undoWeekStep;
const updateGoalAction = goalOffline.update;

const SOURCE_LINK: Record<string, { href: string; label: string }> = {
  pipeline: { href: "/pipeline", label: "Kommt aus der Pipeline" },
  youtube: { href: "/youtube?ansicht=rhythmus", label: "Kommt aus dem YouTube-Studio" },
  habit: { href: "/habits", label: "Zählt die Haken im Habit" },
};

// Mehr als fünf aktive Objectives gleichzeitig verwässern den Fokus (OKR-Faustregel)
const MAX_FOCUS = 5;

const X = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

function timeframe(o: { startDate: string | null; dueDate: string | null }, today: string): string {
  const q = quarterLabel(o.startDate, o.dueDate);
  const range = q ?? (o.startDate && o.dueDate ? `${fmtDay(o.startDate)} bis ${fmtDay(o.dueDate)}` : o.dueDate ? `bis ${fmtDay(o.dueDate)}` : "");
  const left = daysLeft(o.dueDate, today);
  return [range, left !== null && left >= 0 ? `noch ${left} ${left === 1 ? "Tag" : "Tage"}` : left !== null ? "Zeitraum vorbei" : ""].filter(Boolean).join(" · ");
}

// ---------- Übersicht ----------

// Übersicht: nur die Objectives als Kacheln (20.11.2026). Die Key Results stehen auf der Seite des Objectives.
export function ZieleView({ objectives, areas, today }: { objectives: Objective[]; areas: Area[]; today: string }) {
  const active = objectives.filter((o) => !o.doneAt && !o.archivedAt);
  const done = objectives.filter((o) => o.doneAt && !o.archivedAt);
  const archived = objectives.filter((o) => o.archivedAt);

  // Sortiert nach der Reihenfolge der Bereiche, ohne Bereich zuletzt
  const order = (id: number | null) => {
    const i = areas.findIndex((a) => a.id === id);
    return i < 0 ? areas.length : i;
  };
  const cards = [...active].sort((a, b) => order(a.areaId) - order(b.areaId));

  return (
    <>
      {active.length === 0 ? (
        <section className="os-card">
          <div className="os-empty">
            <strong>Noch kein Objective</strong>
            <span>
              Ein Objective ist das große Ziel, qualitativ und motivierend, zum Beispiel „Fit und klar ins neue Jahr starten“. Darunter setzt du zwei bis fünf
              Key Results, an denen du messbar erkennst, dass du es geschafft hast. Leg oben rechts los.
            </span>
          </div>
        </section>
      ) : (
        <>
          {active.length > MAX_FOCUS && (
            <p className="os-goal-draft-note">
              {active.length} Objectives laufen gleichzeitig. Drei bis fünf halten den Fokus, überleg, ob eins warten kann (Archiv).
            </p>
          )}
          <div className="ok-tiles">
            {cards.map((o) => <ObjectiveTile key={o.id} o={o} area={areas.find((a) => a.id === o.areaId) ?? null} today={today} />)}
          </div>
        </>
      )}

      {done.length > 0 && <SmallList title="Erreicht" id="ok-done" list={done} areas={areas} today={today} />}
      {archived.length > 0 && <SmallList title="Archiv" id="ok-arch" list={archived} areas={areas} today={today} collapsed />}
    </>
  );
}

function ObjectiveTile({ o, area, today }: { o: Objective; area: Area | null; today: string }) {
  const p = objectiveProgress(o, today);
  const pace = o.krs.length ? paceText({ pct: p.pct, expected: p.expected, head: "", sub: "", reached: p.reached }) : "";
  const krLine = o.krs.length === 0 ? "Noch keine Key Results" : `${p.krDone} von ${p.krCount} Key Results erreicht`;
  return (
    <Link href={`/ziele/${o.id}`} className="os-card ok-tile" data-color={colorKey(area?.color)} style={colorStyle(area?.color)}>
      <span className="os-goal-area">
        <span className="os-col-dot" data-color={colorKey(area?.color) ?? "grau"} style={colorStyle(area?.color)} />
        {[area?.name ?? "Ohne Bereich", timeframe(o, today)].filter(Boolean).join(" · ")}
      </span>
      <h2 className="ok-tile-title">{o.title}</h2>
      <div className="ok-tile-foot">
        <div className="ok-tile-pct">
          {o.krs.length > 0 && <strong>{Math.round(p.pct)} %</strong>}
          <ConfidenceChip o={o} />
        </div>
        <GoalBar pct={p.pct} expected={o.krs.length ? p.expected : null} label={`${o.title} ${Math.round(p.pct)} Prozent`} />
        <span className="os-card-meta">{[krLine, pace].filter(Boolean).join(" · ")}</span>
      </div>
    </Link>
  );
}

function SmallList({ title, id, list, areas, today, collapsed }: { title: string; id: string; list: Objective[]; areas: Area[]; today: string; collapsed?: boolean }) {
  const [open, setOpen] = useState(!collapsed);
  return (
    <section className="os-card" aria-labelledby={id}>
      <div className="os-card-head">
        <h2 id={id} className="os-card-title">{title}</h2>
        <span className="os-tile-count">{list.length}</span>
        {collapsed && (
          <button type="button" className="os-next-btn" aria-expanded={open} onClick={() => setOpen(!open)} style={{ marginLeft: "auto" }}>
            {open ? "Zuklappen" : "Zeigen"}
          </button>
        )}
      </div>
      {open && (
        <ul className="os-list">
          {list.map((o) => {
            const area = areas.find((a) => a.id === o.areaId);
            const p = objectiveProgress(o, today);
            return (
              <li key={o.id}>
                <Link href={`/ziele/${o.id}`} className="os-list-item">
                  <span className="os-col-dot" data-color={colorKey(area?.color) ?? "grau"} style={colorStyle(area?.color)} />
                  <span className="grow">{o.title}</span>
                  <span className="os-card-meta">
                    {o.krs.length ? `${Math.round(p.pct)} %` : ""}
                    {o.doneAt ? ` · ${fmtDay(o.doneAt.slice(0, 10))}` : ""}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ConfidenceChip({ o }: { o: Objective }) {
  const last = o.checkins[0];
  const c = CONFIDENCE.find((x) => x.key === last?.confidence);
  if (!c) return null;
  return (
    <span className="ok-conf" data-color={c.color} title={`Letzter Check-in, Woche ab ${fmtDay(last.weekStart)}${last.note ? `: ${last.note}` : ""}`}>
      <span className="os-col-dot" data-color={c.color} />
      {c.label}
    </span>
  );
}

// ---------- Seite eines Objectives ----------

type DetailProps = { objective: Objective; objectives: Objective[]; areas: Area[]; habits: HabitOption[]; today: string };

// Oben das Objective mit Fortschritt und Warum, darunter jedes Key Result als eigene Karte (KR 1, KR 2 …)
export function ObjectiveDetail({ objective: fromServer, objectives, areas, habits, today }: DetailProps) {
  const router = useRouter();
  const queueKey = usePendingKey();
  // Offline eingetragene Stände gleich mit anzeigen
  const o = useMemo(() => (queueKey ? { ...fromServer, krs: overlayGoals(fromServer.krs).filter((k) => k.objectiveId === fromServer.id) } : fromServer), [fromServer, queueKey]);
  const [editObj, setEditObj] = useState(false);
  const [openKr, setOpenKr] = useState<number | null>(null);
  const [newKr, setNewKr] = useState(false);

  const area = areas.find((a) => a.id === o.areaId) ?? null;
  const p = objectiveProgress(o, today);
  const pace = o.krs.length ? paceText({ pct: p.pct, expected: p.expected, head: "", sub: "", reached: p.reached }) : "";
  const krs = [...o.krs].sort((a, b) => Number(!!a.doneAt) - Number(!!b.doneAt));
  const kr = o.krs.find((k) => k.id === openKr) ?? null;
  const state = o.archivedAt ? "archiviert" : o.doneAt ? "erreicht" : "";

  return (
    <>
      <section className="os-card ok-card" data-color={colorKey(area?.color)} style={colorStyle(area?.color)} aria-label="Fortschritt">
        <div className="ok-head">
          <div className="ok-head-text">
            <span className="os-goal-area">
              <span className="os-col-dot" data-color={colorKey(area?.color) ?? "grau"} style={colorStyle(area?.color)} />
              {[area?.name ?? "Ohne Bereich", timeframe(o, today), state].filter(Boolean).join(" · ")}
            </span>
            <span className="os-card-meta">{[o.krs.length ? `${p.krDone} von ${p.krCount} Key Results erreicht` : "Noch keine Key Results", pace].filter(Boolean).join(" · ")}</span>
          </div>
          <div className="ok-pct">
            {o.krs.length > 0 && <strong>{Math.round(p.pct)} %</strong>}
            <ConfidenceChip o={o} />
          </div>
        </div>
        {o.krs.length > 0 && <GoalBar pct={p.pct} expected={p.expected} label={`Objective ${Math.round(p.pct)} Prozent`} />}
        {o.notes && (
          <div className="ok-why">
            <span className="os-form-label">Warum</span>
            <p>{o.notes}</p>
          </div>
        )}
        <div>
          <button type="button" className="os-next-btn is-md" onClick={() => setEditObj(true)}>Objective bearbeiten</button>
        </div>
      </section>

      <section className="ok-krsec" aria-labelledby="ok-krs-title">
        <div className="ok-krsec-head">
          <h2 id="ok-krs-title" className="ok-krsec-title">Key Results <span className="os-tile-count">{krs.length}</span></h2>
          <button type="button" className="os-btn" onClick={() => setNewKr(true)}>+ Key Result</button>
        </div>
        {krs.length === 0 ? (
          <section className="os-card">
            <p className="os-card-meta" style={{ margin: 0 }}>
              Woran erkennst du messbar, dass du das Objective erreicht hast? Zwei bis fünf Key Results reichen.
            </p>
          </section>
        ) : (
          <div className="ok-krgrid">
            {krs.map((g, i) => <KrCard key={g.id} n={i + 1} g={g} habits={habits} today={today} onOpen={() => setOpenKr(g.id)} />)}
          </div>
        )}
        {krs.length > 5 && <p className="os-card-meta" style={{ margin: 0 }}>Mehr als fünf Key Results: vielleicht sind einige eher Aufgaben als Ergebnisse.</p>}
      </section>

      {o.checkins.length > 0 && (
        <section className="os-card" aria-labelledby="ok-ck-title">
          <div className="os-card-head">
            <h2 id="ok-ck-title" className="os-card-title">Check-ins</h2>
          </div>
          <ul className="os-list">
            {o.checkins.map((c) => {
              const conf = CONFIDENCE.find((x) => x.key === c.confidence);
              return (
                <li key={c.weekStart} className="os-list-item" style={{ alignItems: "flex-start" }}>
                  <span className="os-card-meta" style={{ minWidth: 64 }}>ab {fmtDay(c.weekStart)}</span>
                  {conf && <span className="os-col-dot" data-color={conf.color} style={{ marginTop: 6 }} />}
                  <span className="grow">{[conf?.label, c.note].filter(Boolean).join(": ")}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {editObj && <ObjectiveDrawer o={o} areas={areas} today={today} onClose={() => setEditObj(false)} onGone={() => router.push("/ziele")} />}
      {kr && <KrDrawer key={kr.id} g={kr} parent={o} objectives={objectives} habits={habits} today={today} onClose={() => setOpenKr(null)} />}
      {newKr && <KrDialog objectiveId={o.id} habits={habits} onClose={() => setNewKr(false)} />}
    </>
  );
}

function KrCard({ n, g, habits, today, onOpen }: { n: number; g: Goal; habits: HabitOption[]; today: string; onOpen: () => void }) {
  const p = goalProgress(g, today);
  const habit = g.source === "habit" ? habits.find((h) => h.id === g.habitId) : null;
  const reached = !!g.doneAt || p.reached;
  return (
    <article className={`os-card ok-kr${reached ? " is-reached" : ""}`}>
      <div className="ok-kr-top">
        <span className="ok-kr-label">KR {n}{reached ? " · erreicht" : ""}</span>
        <button type="button" className="os-next-btn" onClick={onOpen}>Bearbeiten</button>
      </div>
      <button type="button" className="ok-kr-title" onClick={onOpen}>{g.title}</button>
      <div className="ok-kr-bottom">
      <div className="ok-kr-num">
        <strong>{p.head}</strong>
        <span className="os-card-meta">{p.sub}</span>
        <span className="ok-kr-pct">{Math.round(p.pct)} %</span>
      </div>
      {g.kind !== "janein" && <GoalBar pct={p.pct} expected={p.expected} label={`${g.title}: ${p.head} ${p.sub}`} thin />}
      {g.kind === "woche" && <WeekStrip goal={g} />}
      {(habit || g.extra) && <span className="os-card-meta">{[habit ? `Habit „${habit.title}“` : "", g.extra].filter(Boolean).join(" · ")}</span>}
      <Tracker goal={g} compact />
      </div>
    </article>
  );
}

export function GoalBar({ pct, expected, label, thin }: { pct: number; expected: number | null; label: string; thin?: boolean }) {
  return (
    <div className={`os-goal-bar${thin ? " is-thin" : ""}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label}>
      <span style={{ width: `${pct}%` }} />
      {expected !== null && expected > 0 && expected < 100 && <i style={{ left: `${expected}%` }} title="Stand laut Zeitplan" />}
    </div>
  );
}

// Die letzten Wochen als Kästchen: voll, wenn der Wochenwert erreicht ist
function WeekStrip({ goal: g }: { goal: Goal }) {
  const t = g.targetValue ?? 0;
  if (!g.weeks.length) return null;
  return (
    <div className="os-goal-weeks" role="list" aria-label="Letzte Wochen" style={{ gridTemplateColumns: `repeat(${g.weeks.length}, minmax(0, 1fr))` }}>
      {g.weeks.map((w, i) => {
        const now = i === g.weeks.length - 1;
        const label = `Woche ab ${fmtDay(w.start)}: ${fmtNum(w.count)} von ${fmtNum(t)}${now ? " (diese Woche)" : ""}`;
        return (
          <span
            key={w.start}
            role="listitem"
            className={`os-goal-week${w.count >= t && t > 0 ? " is-full" : w.count > 0 ? " is-part" : ""}${now ? " is-now" : ""}`}
            title={label}
            aria-label={label}
          >
            <span style={{ height: `${t > 0 ? Math.min(100, (w.count / t) * 100) : 0}%` }} />
          </span>
        );
      })}
    </div>
  );
}

// Kleiner Verlauf für Werte von A nach B, Ziellinie gestrichelt
function Spark({ goal: g }: { goal: Goal }) {
  const pts = [...g.entries].reverse().filter((e) => e.value !== null).map((e) => e.value!) as number[];
  const start = startOf(g);
  if (start !== null && pts[0] !== start) pts.unshift(start);
  if (pts.length < 2) return null;
  const all = g.targetValue !== null ? [...pts, g.targetValue] : pts;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const y = (v: number) => (max === min ? 16 : 30 - ((v - min) / (max - min)) * 28);
  const x = (i: number) => (i / (pts.length - 1)) * 100;
  return (
    <svg className="os-goal-spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      {g.targetValue !== null && <line x1="0" x2="100" y1={y(g.targetValue)} y2={y(g.targetValue)} className="is-target" vectorEffect="non-scaling-stroke" />}
      <polyline points={pts.map((v, i) => `${x(i)},${y(v)}`).join(" ")} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// ---------- Schnell eintragen (auch auf Heute und im Check-in) ----------

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError(r.error ?? "Nicht gespeichert");
      after?.();
      if (!isQueued(r)) router.refresh();
    });
  return { pending, error, run };
}

// mini: nur −1/+1, für die Heute-Karte
export function Tracker({ goal: g, compact, mini }: { goal: Goal; compact?: boolean; mini?: boolean }) {
  const { pending, error, run } = useAct();
  const [value, setValue] = useState("");
  const [editing, setEditing] = useState(false);
  const src = SOURCE_LINK[g.source];

  if (src) {
    return (
      <div className="os-goal-track">
        <Link href={src.href} className="os-next-btn">{src.label}</Link>
      </div>
    );
  }

  const entry = (placeholder: string, label: string) => (
    <form
      className="os-goal-entry"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addGoalEntryAction(g.id, { value }), () => { setValue(""); setEditing(false); });
      }}
    >
      <label htmlFor={`gv-${g.id}`} className="sr-only">{label}</label>
      <input id={`gv-${g.id}`} className="os-text-input" inputMode="decimal" placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} autoFocus={compact && editing} />
      <button type="submit" className="os-next-btn is-md" disabled={pending || !value}>Eintragen</button>
    </form>
  );

  return (
    <div className={`os-goal-track${compact ? " is-compact" : ""}`}>
      {g.kind === "zaehler" && (
        <>
          {(g.currentValue ?? 0) > 0 && (
            <button type="button" className="os-next-btn" disabled={pending} onClick={() => run(() => addGoalEntryAction(g.id, { step: -1 }))} aria-label={`${g.title}: eins zurück`}>
              −1
            </button>
          )}
          <button type="button" className="os-btn is-sm" disabled={pending} onClick={() => run(() => addGoalEntryAction(g.id, { step: 1 }))} aria-label={`${g.title}: plus eins`}>
            +1
          </button>
          {mini ? null : compact && !editing ? (
            <button type="button" className="os-next-btn" onClick={() => setEditing(true)}>Stand setzen</button>
          ) : (
            entry(`Stand (jetzt ${fmtNum(g.currentValue ?? 0)})`, "Stand setzen")
          )}
        </>
      )}
      {g.kind === "woche" && (
        <>
          {(g.weeks.at(-1)?.count ?? 0) > 0 && (
            <button type="button" className="os-next-btn" disabled={pending} onClick={() => run(() => undoWeekStepAction(g.id))} aria-label="Letzten Eintrag dieser Woche zurücknehmen">
              −1
            </button>
          )}
          <button type="button" className="os-btn is-sm" disabled={pending} onClick={() => run(() => addGoalEntryAction(g.id, { step: 1 }))}>
            +1 {g.unit || "Mal"}
          </button>
        </>
      )}
      {g.kind === "zahl" &&
        (compact && !editing ? (
          <button type="button" className="os-btn is-sm" onClick={() => setEditing(true)}>Neuer Stand</button>
        ) : (
          entry(g.currentValue !== null ? `Neuer Stand (${fmtNum(g.currentValue)})` : "Erster Stand", "Neuer Stand")
        ))}
      {g.kind === "janein" && (
        <button type="button" className={g.doneAt ? "os-next-btn is-md" : "os-btn is-sm"} disabled={pending} onClick={() => run(() => setGoalDoneAction(g.id, !g.doneAt))}>
          {g.doneAt ? "Wieder offen" : "Erreicht"}
        </button>
      )}
      {g.kind === "meilensteine" && !compact && <MilestoneChecks goal={g} limit={4} />}
      {error && <p className="os-error" role="alert" style={{ margin: 0, width: "100%" }}>{error}</p>}
    </div>
  );
}

function MilestoneChecks({ goal: g, limit }: { goal: Goal; limit?: number }) {
  const { pending, error, run } = useAct();
  const list = g.milestones;
  const shown = limit ? [...list.filter((m) => !m.done), ...list.filter((m) => m.done)].slice(0, limit) : list;
  const toggle = (id: string) => run(() => saveMilestonesAction(g.id, list.map((m) => (m.id === id ? { ...m, done: !m.done } : m))));
  if (list.length === 0) return <span className="os-card-meta">Schritte legst du im Key Result an.</span>;
  return (
    <ul className="os-list os-goal-steps">
      {shown.map((m) => (
        <li key={m.id} className="os-check-row">
          <input type="checkbox" id={`ms-${g.id}-${m.id}`} checked={m.done} disabled={pending} onChange={() => toggle(m.id)} />
          <label htmlFor={`ms-${g.id}-${m.id}`} className={m.done ? "is-done" : undefined}>{m.text}</label>
        </li>
      ))}
      {limit && list.length > limit && <li className="os-card-meta">und {list.length - limit} weitere</li>}
      {error && <li className="os-error" role="alert">{error}</li>}
    </ul>
  );
}

// ---------- Dialoge und Panels ----------

function useLock(onClose: () => void) {
  const ref = useRef(onClose);
  useEffect(() => {
    ref.current = onClose;
  });
  useEffect(() => {
    document.documentElement.classList.add("os-lock");
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && ref.current();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("os-lock");
    };
  }, []);
}

function Dialog({ label, onClose, onSubmit, children }: { label: string; onClose: () => void; onSubmit: () => void; children: React.ReactNode }) {
  useLock(onClose);
  return (
    <div className="os-dialog-wrap" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="os-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <h2 className="os-card-title">{label}</h2>
        {children}
      </form>
    </div>
  );
}

function Drawer({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const panelRef = useRef<HTMLElement>(null);
  useLock(onClose);
  useEffect(() => panelRef.current?.focus({ preventScroll: true }), []);
  return (
    <>
      <div className="os-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside ref={panelRef} tabIndex={-1} className="os-drawer" role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </aside>
    </>
  );
}

function DrawerHead({ meta, title, sub, onClose }: { meta: string; title: string; sub?: string; onClose: () => void }) {
  return (
    <div className="os-drawer-head">
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="os-card-meta">{meta}</span>
        <h2 className="os-goal-detail-title">{title}</h2>
        {sub && <span className="os-card-meta">{sub}</span>}
      </div>
      <button type="button" className="os-mini-btn" onClick={onClose} aria-label="Schließen">
        <X />
      </button>
    </div>
  );
}

// ---------- Objective: Formular, neu, bearbeiten ----------

const toObjForm = (o?: Objective, today?: string): ObjectiveForm => {
  const q = today ? quarterOf(today) : null;
  return {
    title: o?.title ?? "",
    areaId: o?.areaId ?? "",
    notes: o?.notes ?? "",
    startDate: o ? o.startDate ?? "" : q?.start ?? "",
    dueDate: o ? o.dueDate ?? "" : q?.end ?? "",
  };
};

function ObjectiveFields({ v, set, areas, today }: { v: ObjectiveForm; set: (v: ObjectiveForm) => void; areas: Area[]; today: string }) {
  const f = (k: keyof ObjectiveForm) => (e: { target: { value: string } }) => set({ ...v, [k]: e.target.value });
  const quarters = [quarterOf(today), quarterOf(today, 1)];
  return (
    <div className="os-form-grid">
      <label htmlFor="of-title">Objective</label>
      <input id="of-title" className="os-text-input" value={v.title} onChange={f("title")} placeholder="zum Beispiel Fit und klar ins neue Jahr starten" />

      <label htmlFor="of-area">Bereich</label>
      <select id="of-area" className="os-select" value={v.areaId ?? ""} onChange={(e) => set({ ...v, areaId: e.target.value })}>
        <option value="">Ohne Bereich</option>
        {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>

      <span className="os-form-label">Zeitraum</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="os-chips" role="group" aria-label="Quartal wählen">
          {quarters.map((q) => (
            <button
              key={q.label}
              type="button"
              className={`os-chip${v.startDate === q.start && v.dueDate === q.end ? " is-on" : ""}`}
              aria-pressed={v.startDate === q.start && v.dueDate === q.end}
              onClick={() => set({ ...v, startDate: q.start, dueDate: q.end })}
            >
              {q.label}
            </button>
          ))}
        </div>
        <div className="os-goal-pair">
          <input type="date" className="os-text-input" value={v.startDate} onChange={f("startDate")} aria-label="Ab" />
          <input type="date" className="os-text-input" value={v.dueDate} onChange={f("dueDate")} aria-label="Bis" />
        </div>
      </div>

      <label htmlFor="of-notes">Warum</label>
      <textarea id="of-notes" className="os-notes os-goal-notes" value={v.notes} onChange={f("notes")} placeholder="Warum ist dir das wichtig? Was ändert sich, wenn du es erreichst?" />
    </div>
  );
}

export function NewObjectiveButton({ areas, today }: { areas: Area[]; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<ObjectiveForm>(() => toObjForm(undefined, today));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" className="os-btn" onClick={() => { setV(toObjForm(undefined, today)); setError(null); setOpen(true); }}>Neues Objective</button>
      {open && (
        <Dialog
          label="Neues Objective"
          onClose={() => setOpen(false)}
          onSubmit={() =>
            start(async () => {
              const r = await createObjectiveAction(v).catch(() => ({ ok: false as const, error: "Gerade keine Verbindung, Objectives brauchen Netz" }));
              if (!r.ok) return setError(r.error);
              setOpen(false);
              if (r.data) router.push(`/ziele/${r.data}`);
              else router.refresh();
            })
          }
        >
          <ObjectiveFields v={v} set={setV} areas={areas} today={today} />
          <p className="os-card-meta" style={{ margin: 0 }}>Danach landest du auf der Seite des Objectives und legst dort die Key Results an.</p>
          <div className="os-dialog-row">
            <button type="submit" className="os-btn" disabled={pending}>Anlegen</button>
            <button type="button" className="os-next-btn is-md" onClick={() => setOpen(false)}>Abbrechen</button>
          </div>
          {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
        </Dialog>
      )}
    </>
  );
}

function ObjectiveDrawer({ o, areas, today, onClose, onGone }: { o: Objective; areas: Area[]; today: string; onClose: () => void; onGone: () => void }) {
  const router = useRouter();
  const [v, setV] = useState<ObjectiveForm>(toObjForm(o));
  const [status, setStatus] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const p = objectiveProgress(o, today);
  const dirty = JSON.stringify(v) !== JSON.stringify(toObjForm(o));
  const call = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) =>
    start(async () => {
      setError(null);
      const r = await fn().catch(() => ({ ok: false, error: "Gerade keine Verbindung" }));
      if (!r.ok) return setError(r.error ?? "Nicht gespeichert");
      after?.();
      router.refresh();
    });

  return (
    <Drawer label={`Objective: ${o.title}`} onClose={onClose}>
      <DrawerHead
        meta={["Objective", o.doneAt ? "erreicht" : "", o.archivedAt ? "archiviert" : ""].filter(Boolean).join(" · ")}
        title={o.title}
        sub={o.krs.length ? `${Math.round(p.pct)} % · ${p.krDone} von ${p.krCount} Key Results erreicht` : "Noch keine Key Results"}
        onClose={onClose}
      />
      <form
        style={{ display: "flex", flexDirection: "column", gap: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          setStatus("");
          call(() => updateObjectiveAction(o.id, v), () => setStatus("Gespeichert"));
        }}
      >
        <ObjectiveFields v={v} set={(x) => { setV(x); setStatus(""); }} areas={areas} today={today} />
        <div className="os-dialog-row" style={{ alignItems: "center" }}>
          <button type="submit" className="os-btn" disabled={pending || !dirty}>Speichern</button>
          <span className="os-saved">{status}</span>
        </div>
      </form>

      <div className="os-dialog-row" style={{ flexWrap: "wrap" }}>
        {!o.archivedAt && (
          <button type="button" className="os-next-btn is-md" disabled={pending} onClick={() => call(() => setObjectiveStateAction(o.id, { done: !o.doneAt }))}>
            {o.doneAt ? "Wieder aktiv" : "Als erreicht markieren"}
          </button>
        )}
        <button type="button" className="os-next-btn is-md" disabled={pending} onClick={() => call(() => setObjectiveStateAction(o.id, { archived: !o.archivedAt }), onClose)}>
          {o.archivedAt ? "Aus dem Archiv holen" : "Archivieren"}
        </button>
        {!confirmDelete ? (
          <button type="button" className="os-next-btn is-md os-danger" onClick={() => setConfirmDelete(true)}>Löschen</button>
        ) : (
          <button type="button" className="os-next-btn is-md os-danger" disabled={pending} onClick={() => call(() => deleteObjectiveAction(o.id), onGone)}>
            Mit {o.krs.length} Key Results löschen
          </button>
        )}
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </Drawer>
  );
}

// ---------- Key Result: Formular, neu, bearbeiten ----------

const toKrForm = (objectiveId: number | null, g?: Goal): GoalForm => ({
  objectiveId,
  source: g?.source ?? "manuell",
  habitId: g?.habitId ?? "",
  title: g?.title ?? "",
  areaId: g?.areaId ?? "",
  kind: g?.kind ?? "zaehler",
  unit: g?.unit ?? "",
  startValue: g?.startValue !== null && g?.startValue !== undefined && g.kind === "zahl" ? String(g.startValue).replace(".", ",") : "",
  targetValue: g?.targetValue !== null && g?.targetValue !== undefined && g.source !== "youtube" && g.source !== "pipeline" ? String(g.targetValue).replace(".", ",") : "",
  startDate: "",
  dueDate: "",
  notes: g?.notes ?? "",
});

const PLACEHOLDER: Record<string, { title: string; target: string; unit: string }> = {
  zaehler: { title: "zum Beispiel 18 Videos veröffentlicht", target: "18", unit: "Videos" },
  zahl: { title: "zum Beispiel Gewicht auf 83 kg", target: "83", unit: "kg" },
  woche: { title: "zum Beispiel 5 Trainings jede Woche", target: "5", unit: "Trainings" },
  janein: { title: "zum Beispiel Urlaub gebucht", target: "", unit: "" },
  meilensteine: { title: "zum Beispiel Website live", target: "", unit: "" },
};

function KrFields({ v, set, habits }: { v: GoalForm; set: (v: GoalForm) => void; habits: HabitOption[] }) {
  const f = (k: keyof GoalForm) => (e: { target: { value: string } }) => set({ ...v, [k]: e.target.value });
  const kind = GOAL_KINDS.find((k) => k.key === v.kind);
  const sources = GOAL_SOURCES.filter((s) => s.kinds.includes(v.kind as Goal["kind"]));
  const source = v.source ?? "manuell";
  const auto = source === "youtube" || source === "pipeline";
  const ph = PLACEHOLDER[v.kind] ?? PLACEHOLDER.zaehler;
  const setKind = (k: string) => {
    const ok = GOAL_SOURCES.find((s) => s.key === source)?.kinds.includes(k as Goal["kind"]);
    set({ ...v, kind: k, source: ok ? source : "manuell" });
  };
  return (
    <div className="os-form-grid">
      <label htmlFor="kf-title">Key Result</label>
      <input id="kf-title" className="os-text-input" value={v.title} onChange={f("title")} placeholder={ph.title} />

      <span className="os-form-label">Art</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div className="os-chips" role="radiogroup" aria-label="Art">
          {GOAL_KINDS.map((k) => (
            <button key={k.key} type="button" role="radio" aria-checked={v.kind === k.key} className={`os-chip${v.kind === k.key ? " is-on" : ""}`} onClick={() => setKind(k.key)}>
              {k.label}
            </button>
          ))}
        </div>
        {kind && <span className="os-card-meta">{kind.hint}</span>}
      </div>

      {sources.length > 1 && (
        <>
          <span className="os-form-label">Stand kommt</span>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div className="os-chips" role="radiogroup" aria-label="Woher der Stand kommt">
              {sources.map((s) => (
                <button key={s.key} type="button" role="radio" aria-checked={source === s.key} className={`os-chip${source === s.key ? " is-on" : ""}`} onClick={() => set({ ...v, source: s.key })}>
                  {s.label}
                </button>
              ))}
            </div>
            {GOAL_SOURCES.find((s) => s.key === source)?.hint && <span className="os-card-meta">{GOAL_SOURCES.find((s) => s.key === source)!.hint}</span>}
          </div>
        </>
      )}

      {source === "habit" && (
        <>
          <label htmlFor="kf-habit">Habit</label>
          {habits.length ? (
            <select id="kf-habit" className="os-select" value={v.habitId ?? ""} onChange={(e) => set({ ...v, habitId: e.target.value })}>
              <option value="">Habit wählen</option>
              {habits.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
            </select>
          ) : (
            <span className="os-card-meta">Noch keine Habits. Leg zuerst eins unter <Link href="/habits">Habits</Link> an, zum Beispiel „Training“.</span>
          )}
        </>
      )}

      {!auto && (v.kind === "zahl" || v.kind === "woche" || v.kind === "zaehler") && (
        <>
          <label htmlFor="kf-target">{v.kind === "woche" ? "Pro Woche" : "Zielwert"}</label>
          <div className="os-goal-pair">
            <input id="kf-target" className="os-text-input" inputMode="decimal" value={v.targetValue} onChange={f("targetValue")} placeholder={ph.target} />
            <input aria-label="Einheit" className="os-text-input" value={v.unit} onChange={f("unit")} placeholder={ph.unit} />
          </div>
        </>
      )}
      {!auto && v.kind === "zahl" && (
        <>
          <label htmlFor="kf-start">Startwert</label>
          <input id="kf-start" className="os-text-input" inputMode="decimal" value={v.startValue} onChange={f("startValue")} placeholder="leer lassen: erster Eintrag gilt als Start" />
        </>
      )}

      <label htmlFor="kf-notes">Was dahinter steckt</label>
      <textarea id="kf-notes" className="os-notes os-goal-notes" value={v.notes} onChange={f("notes")} placeholder="Wie misst du es, was zählt, was nicht (optional)" />
    </div>
  );
}

function KrDialog({ objectiveId, habits, onClose }: { objectiveId: number; habits: HabitOption[]; onClose: () => void }) {
  const router = useRouter();
  const [v, setV] = useState<GoalForm>(toKrForm(objectiveId));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Dialog
      label="Neues Key Result"
      onClose={onClose}
      onSubmit={() =>
        start(async () => {
          const r = await createGoalAction(v);
          if (!r.ok) return setError(r.error);
          onClose();
          if (!isQueued(r)) router.refresh();
        })
      }
    >
      <KrFields v={v} set={setV} habits={habits} />
      <p className="os-card-meta" style={{ margin: 0 }}>Der Zeitraum kommt vom Objective.</p>
      <div className="os-dialog-row">
        <button type="submit" className="os-btn" disabled={pending}>Anlegen</button>
        <button type="button" className="os-next-btn is-md" onClick={onClose}>Abbrechen</button>
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </Dialog>
  );
}

function KrDrawer({ g, parent, objectives, habits, today, onClose }: { g: Goal; parent: Objective | null; objectives: Objective[]; habits: HabitOption[]; today: string; onClose: () => void }) {
  const router = useRouter();
  const [v, setV] = useState<GoalForm>(toKrForm(g.objectiveId, g));
  const [status, setStatus] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { pending, error, run } = useAct();
  const p = goalProgress(g, today);
  const dirty = JSON.stringify(v) !== JSON.stringify(toKrForm(g.objectiveId, g));
  const manual = g.source === "manuell";
  const movable = objectives.filter((o) => !o.archivedAt || o.id === g.objectiveId);

  return (
    <Drawer label={`Key Result: ${g.title}`} onClose={onClose}>
      <DrawerHead
        meta={[`Key Result · ${GOAL_KINDS.find((k) => k.key === g.kind)?.label}`, parent ? `in „${parent.title}“` : "", g.doneAt ? "erreicht" : ""].filter(Boolean).join(" · ")}
        title={g.title}
        sub={`${p.head} ${p.sub}`}
        onClose={onClose}
      />

      <Tracker goal={g} />
      {g.kind === "zahl" && manual && <Spark goal={g} />}
      {g.kind === "woche" && <WeekStrip goal={g} />}

      <form
        style={{ display: "flex", flexDirection: "column", gap: 16 }}
        onSubmit={(e) => {
          e.preventDefault();
          setStatus("");
          run(() => updateGoalAction(g.id, v), () => setStatus("Gespeichert"));
        }}
      >
        <KrFields v={v} set={(x) => { setV(x); setStatus(""); }} habits={habits} />
        <label className="os-form-label" htmlFor="kf-obj" style={{ marginTop: -4 }}>Gehört zu</label>
        <select id="kf-obj" className="os-select" value={v.objectiveId ?? ""} onChange={(e) => { setV({ ...v, objectiveId: e.target.value }); setStatus(""); }}>
          {movable.map((o) => <option key={o.id} value={o.id}>{o.title}{o.archivedAt ? " (Archiv)" : ""}</option>)}
        </select>
        <div className="os-dialog-row" style={{ alignItems: "center" }}>
          <button type="submit" className="os-btn" disabled={pending || !dirty}>Speichern</button>
          <span className="os-saved">{status}</span>
        </div>
      </form>

      {g.kind === "meilensteine" && <MilestoneEditor goal={g} />}

      {(g.kind === "zahl" || g.kind === "woche" || g.kind === "zaehler") && manual && (
        <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h3 className="os-section-title">Verlauf</h3>
          {g.entries.length === 0 ? (
            <p className="os-card-meta" style={{ margin: 0 }}>Noch nichts eingetragen.</p>
          ) : (
            <ul className="os-list">
              {g.entries.map((e) => (
                <li key={e.id} className="os-list-item">
                  <span className="os-card-meta" style={{ minWidth: 56 }}>{fmtDay(e.day)}</span>
                  <span className="grow">{e.value !== null ? fmtNum(e.value, g.kind === "zaehler" ? "" : g.unit) : `+${fmtNum(e.delta ?? 0)} ${g.unit}`}{e.note ? ` · ${e.note}` : ""}</span>
                  <button type="button" className="os-mini-btn" disabled={pending} onClick={() => run(() => deleteGoalEntryAction(g.id, e.id))} aria-label={`Eintrag vom ${fmtDay(e.day)} löschen`}>
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="os-dialog-row">
        {g.kind !== "janein" && (
          <button type="button" className="os-next-btn is-md" disabled={pending} onClick={() => run(() => setGoalDoneAction(g.id, !g.doneAt))}>
            {g.doneAt ? "Wieder aktiv" : "Als erreicht markieren"}
          </button>
        )}
        {!confirmDelete ? (
          <button type="button" className="os-next-btn is-md os-danger" onClick={() => setConfirmDelete(true)}>Löschen</button>
        ) : (
          <button type="button" className="os-next-btn is-md os-danger" disabled={pending} onClick={() => run(() => deleteGoalAction(g.id), () => { onClose(); router.refresh(); })}>
            Wirklich löschen
          </button>
        )}
      </div>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </Drawer>
  );
}

function MilestoneEditor({ goal: g }: { goal: Goal }) {
  const { pending, error, run } = useAct();
  const [text, setText] = useState("");
  const save = (list: Milestone[]) => run(() => saveMilestonesAction(g.id, list));
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h3 className="os-section-title">Meilensteine</h3>
      {g.milestones.length > 0 && (
        <ul className="os-list">
          {g.milestones.map((m) => (
            <li key={m.id} className="os-check-row">
              <input type="checkbox" id={`md-${m.id}`} checked={m.done} disabled={pending} onChange={() => save(g.milestones.map((x) => (x.id === m.id ? { ...x, done: !x.done } : x)))} />
              <label htmlFor={`md-${m.id}`} className={`grow${m.done ? " is-done" : ""}`} style={{ flex: 1 }}>{m.text}</label>
              <button type="button" className="os-mini-btn" disabled={pending} onClick={() => save(g.milestones.filter((x) => x.id !== m.id))} aria-label={`${m.text} entfernen`}>
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="os-goal-entry"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          save([...g.milestones, { id: crypto.randomUUID(), text: text.trim(), done: false }]);
          setText("");
        }}
      >
        <label htmlFor="ms-new" className="sr-only">Neuer Schritt</label>
        <input id="ms-new" className="os-text-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Neuer Schritt" />
        <button type="submit" className="os-next-btn is-md" disabled={pending || !text.trim()}>Hinzufügen</button>
      </form>
      {error && <p className="os-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </section>
  );
}
